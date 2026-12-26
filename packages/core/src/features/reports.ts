import { idFor } from '../db/ids';
import { and, desc, eq, gt, lt } from 'drizzle-orm';
import type { Db } from '@finanzas/core/db/types';
import * as s from '@finanzas/core/db/schema';
import { closingDateOf, invoiceMonthFor, isCardPayment } from '@finanzas/core/domain/rules';
import { addMonths, dateInMonth, monthOf, daysInMonth } from '@finanzas/core/domain/dates';

export async function loadAll(db: Db) {
  const [accounts, categories, entries, shares, settlements, tags, entryTags, reconciliations, cardPayments, bills] = await Promise.all([
    db.select().from(s.accounts),
    db.select().from(s.categories),
    db.select().from(s.entries),
    db.select().from(s.shares),
    db.select().from(s.settlements),
    db.select().from(s.tags),
    db.select().from(s.entryTags),
    db.select().from(s.reconciliations),
    // pagamentos que o próprio cartão informou; não viram lançamento
    db.select().from(s.bankTransactions).where(eq(s.bankTransactions.isPayment, true)),
    db.select().from(s.bills),
  ]);
  const byId = <T extends { id: number }>(rows: T[]) => new Map(rows.map((r) => [r.id, r]));
  return {
    accounts,
    categories,
    entries,
    shares,
    settlements,
    tags,
    entryTags,
    cardPayments,
    bills,
    reconciled: new Set(reconciliations.map((r) => r.entryId)),
    accountById: byId(accounts),
    categoryById: byId(categories),
    tagById: byId(tags),
  };
}

export type Ledger = Awaited<ReturnType<typeof loadAll>>;
type Entry = Ledger['entries'][number];

/** Pagamento de fatura que entrou como receita no cartão: não é estorno. */
const isBankPayment = (ledger: Ledger, e: Entry) =>
  e.source === 'bank' && e.type === 'income' && ledger.accountById.get(e.accountId)?.kind === 'card' && isCardPayment(e.description);

/** O que é realmente seu: sem a parte que outros reembolsam. Transferências não contam. */
export function ownAmounts(ledger: Ledger) {
  const othersByEntry = new Map<number, number>();
  for (const x of ledger.shares) {
    othersByEntry.set(x.entryId, (othersByEntry.get(x.entryId) ?? 0) + x.amountCents - x.forgivenCents);
  }
  const reimbursedByIncome = new Map<number, number>();
  for (const x of ledger.settlements) {
    if (x.incomeEntryId) {
      reimbursedByIncome.set(x.incomeEntryId, (reimbursedByIncome.get(x.incomeEntryId) ?? 0) + x.amountCents);
    }
  }
  return (e: Entry): { expense: number; income: number } => {
    // movimentações do Pix no crédito: o gasto é a compra do cartão
    if (e.pixEntryId) return { expense: 0, income: 0 };
    if (e.type === 'expense') return { expense: e.amountCents - (othersByEntry.get(e.id) ?? 0), income: 0 };
    if (e.type === 'income') {
      if (isBankPayment(ledger, e)) return { expense: 0, income: 0 };
      const rest = e.amountCents - (reimbursedByIncome.get(e.id) ?? 0);
      // crédito no cartão é estorno: abate a despesa
      return ledger.accountById.get(e.accountId)?.kind === 'card'
        ? { expense: -rest, income: 0 }
        : { expense: 0, income: rest };
    }
    return { expense: 0, income: 0 };
  };
}

export function monthTotals(ledger: Ledger, month: string) {
  const own = ownAmounts(ledger);
  return ledger.entries
    .filter((e) => monthOf(e.date) === month)
    .reduce(
      (sum, e) => ({ income: sum.income + own(e).income, expense: sum.expense + own(e).expense }),
      { income: 0, expense: 0 },
    );
}

type Slice = { id: number; name: string; color: string; cents: number };
const PALETTE = ['#7c6cf0', '#f5a524', '#38bdf8', '#f97d5b', '#22c3a6', '#f472b6', '#84cc16', '#9ca3af'];

export function breakdown(
  ledger: Ledger,
  month: string,
  by: 'category' | 'account' | 'tag',
  kind: 'expense' | 'income' = 'expense',
): Slice[] {
  const own = ownAmounts(ledger);
  const slices = new Map<number, Slice>();
  const add = (id: number, name: string, color: string, cents: number) => {
    const slice = slices.get(id) ?? { id, name, color, cents: 0 };
    slice.cents += cents;
    slices.set(id, slice);
  };
  for (const e of ledger.entries) {
    const cents = own(e)[kind];
    if (monthOf(e.date) !== month || !cents) continue;
    if (by === 'tag') {
      for (const link of ledger.entryTags.filter((x) => x.entryId === e.id)) {
        add(link.tagId, ledger.tagById.get(link.tagId)!.name, PALETTE[link.tagId % PALETTE.length]!, cents);
      }
    } else if (by === 'account') {
      const account = ledger.accountById.get(e.accountId)!;
      add(account.id, account.name, account.color, cents);
    } else {
      let category = e.categoryId ? ledger.categoryById.get(e.categoryId) : undefined;
      if (category?.parentId) category = ledger.categoryById.get(category.parentId) ?? category;
      add(category?.id ?? 0, category?.name ?? 'Sem categoria', category?.color ?? '#6b7280', cents);
    }
  }
  return [...slices.values()].filter((x) => x.cents > 0).sort((a, b) => b.cents - a.cents);
}

export function cashflow(ledger: Ledger, month: string, months = 6) {
  return Array.from({ length: months }, (_, i) => {
    const m = addMonths(month, i - months + 1);
    return { month: m, ...monthTotals(ledger, m) };
  });
}

export function accountBalance(ledger: Ledger, accountId: number): number {
  const account = ledger.accountById.get(accountId)!;
  if (account.pluggyAccountId) return account.bankBalanceCents ?? 0;
  return ledger.entries
    .filter((e) => e.paid)
    .reduce((sum, e) => {
      if (e.accountId === accountId) return sum + (e.type === 'income' ? e.amountCents : -e.amountCents);
      if (e.toAccountId === accountId) return sum + e.amountCents;
      return sum;
    }, account.openingBalanceCents);
}

const near = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) <= 5 * 86_400_000;

/** Compras e pagamentos de cada fatura do cartão. */
function cardStatement(ledger: Ledger, cardId: number) {
  const card = ledger.accountById.get(cardId)!;
  const transfers = ledger.entries.filter((e) => e.type === 'transfer' && e.toAccountId === cardId && e.paid);
  // um pagamento quita a última fatura fechada na data em que foi feito
  const byDate = (date: string) => addMonths(invoiceMonthFor(date, card.closingDay ?? 1, card.dueDay ?? 1), -1);
  const unmatched = [...transfers];
  const reported = new Map<string, number>();
  for (const p of [
    ...ledger.cardPayments.filter((p) => p.accountId === cardId),
    ...ledger.entries.filter((e) => e.accountId === cardId && isBankPayment(ledger, e)),
  ]) {
    const cents = Math.abs(p.amountCents);
    // se você informou este pagamento em outra fatura, vale a que você escolheu
    const i = unmatched.findIndex((x) => x.amountCents === cents && near(x.date, p.date));
    const month = (i >= 0 ? unmatched.splice(i, 1)[0]!.invoiceMonth : null) ?? byDate(p.date);
    reported.set(month, (reported.get(month) ?? 0) + cents);
  }
  const purchases = ledger.entries.filter((e) => e.accountId === cardId && e.type !== 'transfer' && !isBankPayment(ledger, e));
  return {
    card,
    purchases,
    /** total das compras menos estornos */
    gross: (month: string) =>
      purchases
        .filter((e) => e.invoiceMonth === month)
        .reduce((sum, e) => sum + (e.type === 'income' ? -e.amountCents : e.amountCents), 0),
    // o mesmo pagamento aparece na conta e no cartão: vale o maior, nunca a soma
    paid: (month: string) =>
      Math.max(
        transfers.filter((e) => e.invoiceMonth === month).reduce((sum, e) => sum + e.amountCents, 0),
        reported.get(month) ?? 0,
      ),
  };
}

export function invoice(ledger: Ledger, cardId: number, month: string) {
  const { card, purchases, gross, paid: paidIn } = cardStatement(ledger, cardId);
  const items = ledger.entries.filter((e) => e.invoiceMonth === month && (e.accountId === cardId || e.toAccountId === cardId));

  // total que o próprio banco cobrou, quando a fatura já fechou
  const official = (m: string) =>
    ledger.bills.find((x) => x.accountId === cardId && x.month === m && x.totalCents !== null)?.totalCents ?? undefined;

  // o que foi pago a mais na fatura anterior vira crédito nesta (só um mês, para um erro antigo não se arrastar)
  const previous = addMonths(month, -1);
  const before = official(previous) ?? gross(previous);
  // sem total oficial: o histórico importado começa no meio de uma fatura, e a primeira não serve de base
  const complete =
    official(previous) !== undefined ||
    (before > 0 && (!card.pluggyAccountId || purchases.some((e) => e.invoiceMonth && e.invoiceMonth < previous)));
  const billed = official(month);
  let credit = complete && billed === undefined ? Math.max(0, paidIn(previous) - before) : 0;
  // se o banco já lançou o crédito como compra negativa, não desconta de novo
  if (items.some((e) => e.accountId === cardId && e.type === 'income' && e.amountCents === credit && !isBankPayment(ledger, e))) {
    credit = 0;
  }

  const total = billed ?? Math.max(0, gross(month) - credit);
  /** cobrado pelo banco sem lançamento importado */
  const unlisted = billed === undefined ? 0 : Math.max(0, billed - gross(month));
  const paid = paidIn(month);
  const dueDate = dateInMonth(month, card.dueDay ?? 1);
  const closingDate = closingDateOf(month, card.closingDay ?? 1, card.dueDay ?? 1);
  return { items, total, credit, unlisted, paid, open: Math.max(0, total - paid), dueDate, closingDate };
}

/** Limite disponível: do banco quando conectado; senão calculado. */
export function cardAvailable(ledger: Ledger, cardId: number): number | null {
  const card = ledger.accountById.get(cardId)!;
  if (card.pluggyAccountId) return card.bankBalanceCents;
  if (!card.limitCents) return null;
  return ledger.entries.reduce((left, e) => {
    if (e.toAccountId === cardId && e.paid) return left + e.amountCents;
    if (e.accountId !== cardId) return left;
    return left + (e.type === 'income' ? e.amountCents : -e.amountCents);
  }, card.limitCents);
}

/** O último mês, antes deste, que teve algum limite definido. */
export async function lastBudgetMonth(db: Db, month: string): Promise<string | null> {
  const [row] = await db
    .select({ month: s.budgets.month })
    .from(s.budgets)
    .where(and(lt(s.budgets.month, month), gt(s.budgets.limitCents, 0)))
    .orderBy(desc(s.budgets.month))
    .limit(1);
  return row?.month ?? null;
}

export async function budgetsOf(db: Db, month: string): Promise<Map<number, number>> {
  const rows = await db.select().from(s.budgets).where(eq(s.budgets.month, month));
  return new Map(rows.filter((r) => r.limitCents > 0).map((r) => [r.categoryId, r.limitCents]));
}

/**
 * Cada mês tem os seus limites. `carry` (planejamento) assume, num mês ainda sem nenhum,
 * os do último mês definido.
 */
export async function budgetStatus(db: Db, ledger: Ledger, month: string, { carry = false } = {}) {
  let limits = await budgetsOf(db, month);
  if (carry && !limits.size) {
    const last = await lastBudgetMonth(db, month);
    if (last) limits = await budgetsOf(db, last);
  }
  const spent = new Map(breakdown(ledger, month, 'category').map((x) => [x.id, x.cents]));
  return ledger.categories
    .filter((c) => c.type === 'expense' && !c.parentId && !c.archived)
    .map((c) => ({ category: c, limitCents: limits.get(c.id) ?? 0, spentCents: spent.get(c.id) ?? 0 }))
    .sort((a, b) => a.category.name.localeCompare(b.category.name, 'pt-BR'));
}

export async function setBudget(db: Db, categoryId: number, month: string, limitCents: number) {
  if (limitCents <= 0) {
    await db.delete(s.budgets).where(and(eq(s.budgets.categoryId, categoryId), eq(s.budgets.month, month)));
    return;
  }
  await db
    .insert(s.budgets)
    .values({ id: await idFor(db, s.budgets, 'budget', categoryId, month), categoryId, month, limitCents })
    .onConflictDoUpdate({ target: [s.budgets.categoryId, s.budgets.month], set: { limitCents } });
}

/** Traz os limites do mês anterior para as categorias que ainda não têm um neste. */
export async function copyBudgets(db: Db, month: string): Promise<number> {
  const last = await lastBudgetMonth(db, month);
  if (!last) return 0;
  const current = await budgetsOf(db, month);
  const missing = [...(await budgetsOf(db, last))].filter(([categoryId]) => !current.has(categoryId));
  for (const [categoryId, limitCents] of missing) await setBudget(db, categoryId, month, limitCents);
  return missing.length;
}
export async function agendaEventsOf(db: Db, month: string) {
  const all = await db.select().from(s.agendaEvents).orderBy(s.agendaEvents.date);
  return all.filter((e) => monthOf(e.date) === month);
}

/** `hidden`: tirada das sugestões, mas o histórico continua mostrando o nome. */
export async function peopleList(db: Db) {
  const hidden = new Set((await db.select().from(s.settings)).map((x) => x.key));
  const people = await db.select().from(s.people).orderBy(s.people.name);
  return people.map((p) => ({ ...p, hidden: hidden.has(`person.hidden.${p.id}`) }));
}

export async function connectionByItem(db: Db, itemId: string) {
  const [row] = await db.select().from(s.connections).where(eq(s.connections.itemId, itemId));
  return row;
}

export type DayTotals = {
  date: string;
  expense: number;
  income: number;
  /** movimentações do dia, inclusive transferências */
  items: { id: number; description: string; type: Entry['type']; cents: number; /** não entra em despesa nem receita */ outside: boolean }[];
};

/** Um registro para cada dia do mês. Despesa e receita são só a sua parte, como no resto dos relatórios. */
export function dailyTotals(ledger: Ledger, month: string): DayTotals[] {
  const own = ownAmounts(ledger);
  const days: DayTotals[] = Array.from({ length: daysInMonth(month) }, (_, i) => ({
    date: `${month}-${String(i + 1).padStart(2, '0')}`,
    expense: 0,
    income: 0,
    items: [],
  }));
  for (const e of ledger.entries) {
    // o Pix no crédito já aparece na compra do cartão
    if (monthOf(e.date) !== month || e.pixEntryId) continue;
    const day = days[Number(e.date.slice(8)) - 1]!;
    const { expense, income } = own(e);
    day.expense += expense;
    day.income += income;
    const mine = e.type === 'expense' ? expense : e.type === 'income' ? income : 0;
    // reembolso, pagamento de fatura e transferência mostram o valor cheio, marcado como fora do total
    day.items.push({ id: e.id, description: e.description, type: e.type, cents: mine || e.amountCents, outside: !mine });
  }
  return days;
}

export const HEAT_METRICS = [
  ['expense', 'Despesas'],
  ['income', 'Receitas'],
  ['count', 'Movimentações'],
] as const;
export type HeatMetric = (typeof HEAT_METRICS)[number][0];

export const heatValue = (day: DayTotals, metric: HeatMetric) => (metric === 'count' ? day.items.length : day[metric]);

/**
 * Intensidade de 0 a 4 de cada dia. Vale a posição entre os dias com movimento, para um aluguel
 * não deixar todo o resto do mês da mesma cor.
 */
export function heatLevels(values: number[]): number[] {
  // pela posição entre os valores distintos: dias empatados em pouco não podem parecer os mais cheios
  const steps = [...new Set(values.filter((v) => v > 0))].sort((a, b) => a - b);
  return values.map((v) => (v > 0 ? Math.ceil((4 * (steps.indexOf(v) + 1)) / steps.length) : 0));
}

/** Opacidade da cor em cada nível, sobre o fundo escuro. */
export const HEAT_ALPHA = [0, 0.22, 0.42, 0.64, 0.88] as const;
