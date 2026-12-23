import { and, eq } from 'drizzle-orm';
import type { Database, Db } from '@finanzas/core/db/types';
import * as s from '@finanzas/core/db/schema';
import { addDays, addMonths, addMonthsToDate, diffDays, monthOf } from '@finanzas/core/domain/dates';
import { formatBRL } from '@finanzas/core/domain/money';
import { closingDateOf } from '@finanzas/core/domain/rules';
import { planCycles, reserveFor, type PlanItem, type Salary } from '@finanzas/core/domain/planning';
import { createEntry } from './entries';
import { pendingReconciliation } from './reconciliation';
import { accountBalance, budgetStatus, invoice, type Ledger } from './reports';
import { listShares } from './sharing';

/**
 * O banco costuma mandar só a parcela atual (1/3). Completa as que faltam, só em memória,
 * para as próximas faturas não parecerem menores do que serão.
 */
export function withProjectedInstallments(ledger: Ledger, today: string): Ledger {
  const groups = new Map<string, Ledger['entries']>();
  for (const e of ledger.entries) {
    if (e.source !== 'bank' || !e.groupId || !e.installmentTotal || !e.invoiceMonth) continue;
    if (ledger.accountById.get(e.accountId)?.kind !== 'card') continue;
    groups.set(e.groupId, [...(groups.get(e.groupId) ?? []), e]);
  }
  const projected: Ledger['entries'] = [];
  let id = 0;
  for (const list of groups.values()) {
    const latest = list.reduce((a, b) => (b.installmentNumber! > a.installmentNumber! ? b : a));
    // parcelamento parado há tempo não é mais cobrado
    if (latest.invoiceMonth! < addMonths(monthOf(today), -1)) continue;
    for (let n = latest.installmentNumber! + 1; n <= latest.installmentTotal!; n++) {
      const step = n - latest.installmentNumber!;
      // fatura já fechada é o que o banco mandou: não se inventa parcela nela
      const card = ledger.accountById.get(latest.accountId)!;
      const invoiceMonth = addMonths(latest.invoiceMonth!, step);
      if (closingDateOf(invoiceMonth, card.closingDay ?? 1, card.dueDay ?? 1) <= today) continue;
      projected.push({
        ...latest,
        id: --id,
        installmentNumber: n,
        date: addMonthsToDate(latest.date, step),
        invoiceMonth,
      });
    }
  }
  return projected.length ? { ...ledger, entries: [...ledger.entries, ...projected] } : ledger;
}

export async function loadPlan(db: Db, ledger: Ledger, today: string) {
  const recurrences = await db.select().from(s.recurrences).where(eq(s.recurrences.type, 'income'));
  const marked = new Set(recurrences.filter((r) => r.salary).map((r) => r.id));
  const onAccount = (accountId: number) => ledger.accountById.get(accountId)?.kind === 'account';

  // marcado como pago à mão, mas o banco ainda não mostra: o saldo (que vem do banco) não o inclui
  const bank = await db.select().from(s.bankTransactions);
  const since = addDays(today, -5);
  const notInBank = (e: Ledger['entries'][number]) => {
    if (e.source !== 'manual' || !e.paid || ledger.reconciled.has(e.id)) return false;
    if (!ledger.accountById.get(e.accountId)?.pluggyAccountId || e.date < since || e.date > today) return false;
    return !bank.some((t) => {
      if (t.accountId !== e.accountId || Math.abs(diffDays(t.date, e.date)) > 5) return false;
      if (e.type !== 'income') return t.amountCents === -e.amountCents;
      // o salário varia de um mês para outro
      return t.amountCents >= e.amountCents * 0.7 && t.amountCents <= e.amountCents * 1.3;
    });
  };

  const salaries: Salary[] = ledger.entries    .filter((e) => e.type === 'income' && e.recurrenceId && marked.has(e.recurrenceId) && onAccount(e.accountId))
    .map((e) => ({ id: e.id, date: e.date, paid: e.paid && !notInBank(e), cents: e.amountCents, label: e.description }))
    // os ids não seguem a ordem das datas
    .sort((a, b) => a.date.localeCompare(b.date));
  const salaryIds = new Set(salaries.map((x) => x.id));

  const balanceCents = ledger.accounts
    .filter((a) => !a.archived && a.kind === 'account')
    .reduce((sum, a) => sum + accountBalance(ledger, a.id), 0);

  // transferência prevista fica de fora (a fatura já aparece); marcada como paga e fora do banco, desconta
  const items: PlanItem[] = ledger.entries
    .filter((e) => (e.type === 'transfer' ? notInBank(e) : !e.paid || notInBank(e)) && onAccount(e.accountId) && !salaryIds.has(e.id))
    .map((e) => ({
      key: `e${e.id}`,
      entryId: e.id,
      label: e.description + (e.installmentTotal ? ` (${e.installmentNumber}/${e.installmentTotal})` : ''),
      date: e.date,
      // conta a pagar entra inteira: o que outros reembolsam só conta quando cair
      cents: e.type === 'income' ? e.amountCents : -e.amountCents,
      kind: e.type === 'income' ? ('income' as const) : ('bill' as const),
      salaryEntryId: e.salaryEntryId,
      note: e.paid ? 'Marcada como paga, ainda não saiu no banco' : undefined,
    }));

  const projected = withProjectedInstallments(ledger, today);
  const lateInvoices: { label: string; date: string; cents: number; cardId: number; month: string }[] = [];
  for (const card of projected.accounts.filter((a) => !a.archived && a.kind === 'card')) {
    for (let n = -3; n <= 8; n++) {
      const month = addMonths(monthOf(today), n);
      const bill = invoice(ledger, card.id, month);
      // o que ainda não veio do banco fica numa linha à parte, para a fatura bater com a do cartão
      const planned = invoice(projected, card.id, month);
      // uma linha por fatura: o que o banco já mandou mais as parcelas que ainda vão entrar
      const extra = Math.max(0, planned.open - bill.open);
      const label = `Fatura ${card.name}`;
      if (bill.dueDate < today) {
        // vencida e em aberto pode ser só um pagamento não identificado: avisa, não soma.
        // No cartão conectado, se houve pagamento, o banco cobra o que sobrar na fatura seguinte.
        if (bill.open > 0 && !(card.pluggyAccountId && bill.paid > 0)) {
          lateInvoices.push({ label, date: bill.dueDate, cents: bill.open, cardId: card.id, month });
        }
        continue;
      }
      const cents = bill.open + extra;
      if (cents <= 0) continue;
      const note = extra
        ? bill.open
          ? `${formatBRL(bill.open)} até agora + ${formatBRL(extra)} em parcelas que ainda vão entrar`
          : 'Só parcelas previstas'
        : bill.closingDate > today
          ? 'Valor até agora'
          : undefined;
      items.push({ key: `c${card.id}-${month}`, label, date: bill.dueDate, cents: -cents, kind: 'invoice', note });
    }
  }
  const cycles = planCycles(balanceCents, salaries, items, today);

  // limites de gastos: o que ainda deve sair além do que já está lançado
  const remaining = new Map<string, number>();
  let hasLimits = false;
  for (let month = monthOf(today); month <= monthOf(cycles.at(-1)!.end); month = addMonths(month, 1)) {
    const status = await budgetStatus(db as Database, projected, month, { carry: true });
    hasLimits ||= status.some((x) => x.limitCents > 0);
    remaining.set(month, status.reduce((sum, x) => sum + (x.limitCents ? Math.max(0, x.limitCents - x.spentCents) : 0), 0));
  }
  const reserves = hasLimits ? cycles.map((c) => reserveFor(c, remaining, today)) : null;

  const { suggestions } = await pendingReconciliation(db);
  const owedCents = (await listShares(db)).reduce((sum, x) => sum + Math.max(0, x.openCents), 0);

  return {
    today,
    balanceCents,
    hasSalary: marked.size > 0,
    salaries,
    cycles: cycles.map((c, i) => ({
      ...c,
      reserveCents: reserves?.[i] ?? null,
      /** acumulado se você gastar até os limites deste ciclo e dos anteriores */
      accumulatedReservedCents: reserves ? c.accumulatedCents - reserves.slice(0, i + 1).reduce((a, b) => a + b, 0) : null,
    })),
    lateInvoices,
    /** previstos que parecem já estar no extrato: contariam duas vezes */
    alreadyInBank: suggestions.size,
    owedCents,
    incomeRecurrences: recurrences,
  };
}

export type Plan = Awaited<ReturnType<typeof loadPlan>>;

export async function setSalary(db: Database, recurrenceId: number) {
  await db.transaction(async (tx) => {
    const [rule] = await tx
      .select()
      .from(s.recurrences)
      .where(and(eq(s.recurrences.id, recurrenceId), eq(s.recurrences.type, 'income')));
    if (!rule) throw new Error('Escolha uma receita fixa');
    await tx.update(s.recurrences).set({ salary: false });
    await tx.update(s.recurrences).set({ salary: true }).where(eq(s.recurrences.id, recurrenceId));
  });
}

/** Cria a receita mensal do salário a partir do próximo recebimento. */
export async function createSalary(db: Database, input: { amountCents: number; date: string; accountId: number }) {
  const categories = await db.select().from(s.categories);
  const category = categories.find((c) => c.type === 'income' && !c.archived && /sal[aá]rio/i.test(c.name));
  const [first] = await createEntry(db, {
    type: 'income',
    description: 'Salário',
    ...input,
    categoryId: category?.id ?? null,
    repeat: 'monthly',
  });
  const [entry] = await db.select().from(s.entries).where(eq(s.entries.id, first!));
  await setSalary(db, entry!.recurrenceId!);
}

/** Pagar uma conta com outro salário; `null` volta ao ciclo da data. */
export async function moveToSalary(db: Database, entryId: number, salaryEntryId: number | null) {
  await db.update(s.entries).set({ salaryEntryId }).where(eq(s.entries.id, entryId));
}
