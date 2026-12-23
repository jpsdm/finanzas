import { idFor } from '../db/ids';
import { and, eq, isNull } from 'drizzle-orm';
import type { Database, Db } from '@finanzas/core/db/types';
import * as s from '@finanzas/core/db/schema';
import { compatibleTypes, matchScore } from '@finanzas/core/domain/rules';
import { invoiceMonthOfEntry, type Entry, scoped, type Scope } from './entries';

/**
 * Esquerda: lançamentos manuais sem par, em contas conectadas.
 * Direita: lançamentos criados pela importação que ainda podem ser ligados a um manual.
 */
export async function pendingReconciliation(db: Db) {
  const accounts = await db.select().from(s.accounts);
  const connected = new Set(accounts.filter((a) => a.pluggyAccountId).map((a) => a.id));
  const reconciled = new Set((await db.select().from(s.reconciliations)).map((r) => r.entryId));
  const manual = (await db.select().from(s.entries).where(eq(s.entries.source, 'manual')).orderBy(s.entries.date))
    .filter((e) => connected.has(e.accountId) && !reconciled.has(e.id));
  const imported = await db
    .select({ tx: s.bankTransactions, entry: s.entries })
    .from(s.bankTransactions)
    .innerJoin(s.entries, eq(s.bankTransactions.entryId, s.entries.id))
    .where(isNull(s.entries.pixEntryId))
    .orderBy(s.entries.date);

  const side = (e: Entry) => ({ ...e });
  const suggestions = new Map<number, number>(); // id do manual -> id da transação
  const taken = new Set<number>();
  const pairs = manual
    .flatMap((m) =>
      imported.map((i) => ({ m, i, score: matchScore(side(m), side(i.entry)) })),
    )
    .filter((p) => p.score !== null)
    .sort((a, b) => b.score! - a.score!);
  for (const { m, i } of pairs) {
    if (suggestions.has(m.id) || taken.has(i.tx.id)) continue;
    suggestions.set(m.id, i.tx.id);
    taken.add(i.tx.id);
  }
  return { manual, imported, suggestions };
}

/** Liga a transação do banco a um lançamento manual e remove o que a importação tinha criado. */
export async function reconcile(db: Database, bankTransactionId: number, entryId: number) {
  await db.transaction(async (tx) => {
    const [bank] = await tx.select().from(s.bankTransactions).where(eq(s.bankTransactions.id, bankTransactionId));
    const [manual] = await tx.select().from(s.entries).where(eq(s.entries.id, entryId));
    if (!bank?.entryId || !manual || bank.entryId === entryId) throw new Error('Não é possível conciliar este par');
    const [imported] = await tx.select().from(s.entries).where(eq(s.entries.id, bank.entryId));
    if (!imported || imported.accountId !== manual.accountId || !compatibleTypes(manual.type, imported.type)) {
      throw new Error('Os dois precisam ser da mesma conta e do mesmo tipo');
    }
    const settled = await tx.select().from(s.settlements).where(eq(s.settlements.incomeEntryId, imported.id));
    const importedShares = await tx.select().from(s.shares).where(eq(s.shares.entryId, imported.id));
    const manualShares = await tx.select().from(s.shares).where(eq(s.shares.entryId, manual.id));
    const owed = [...importedShares, ...manualShares].reduce((sum, x) => sum + x.amountCents, 0);
    if (importedShares.length && manualShares.length) {
      throw new Error('Os dois lançamentos estão divididos; remova a divisão de um deles');
    }
    if (owed > imported.amountCents) throw new Error('A divisão é maior que o valor cobrado pelo banco');

    await tx.insert(s.reconciliations).values({
      bankTransactionId,
      entryId,
      previous: {
        paid: manual.paid,
        date: manual.date,
        amountCents: manual.amountCents,
        invoiceMonth: manual.invoiceMonth,
      },
    });
    // o valor e a data reais vêm do banco; descrição, categoria e tags continuam as suas
    await tx
      .update(s.entries)
      .set({
        paid: true,
        date: imported.date,
        amountCents: imported.amountCents,
        // num pagamento de fatura, a fatura paga é a que você informou
        ...(manual.type === 'transfer'
          ? {}
          : { invoiceMonth: imported.invoiceMonth }),
        // sem categoria no manual e sem decisão sua: aproveita a do importado
        ...(manual.type !== 'transfer' && !manual.categoryId && !manual.categorySource
          ? { categoryId: imported.categoryId, categorySource: imported.categorySource, categorySetAt: imported.categorySetAt }
          : {}),
      })
      .where(eq(s.entries.id, entryId));
    if (settled.length) {
      await tx.update(s.settlements).set({ incomeEntryId: entryId }).where(eq(s.settlements.incomeEntryId, imported.id));
    }
    if (importedShares.length) {
      await tx.update(s.shares).set({ entryId }).where(eq(s.shares.entryId, imported.id));
    }
    await tx.delete(s.entries).where(eq(s.entries.id, imported.id));
    if (manual.type === 'transfer') await dropIncomingSide(tx, manual.toAccountId!, imported.amountCents, imported.date);
  });
}

const near = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) <= 5 * 86_400_000;

/** A entrada importada na conta de destino é o outro lado da transferência: não é receita. */
async function dropIncomingSide(db: Db, accountId: number, amountCents: number, date: string) {
  const incoming = await db
    .select({ entry: s.entries })
    .from(s.bankTransactions)
    .innerJoin(s.entries, eq(s.bankTransactions.entryId, s.entries.id))
    .where(and(eq(s.entries.accountId, accountId), eq(s.entries.type, 'income'), eq(s.entries.amountCents, amountCents)));
  const match = incoming.find((x) => near(x.entry.date, date));
  if (match) await db.delete(s.entries).where(eq(s.entries.id, match.entry.id));
}

async function restoreIncomingSide(db: Db, accountId: number, amountCents: number, date: string) {
  const hidden = await db
    .select()
    .from(s.bankTransactions)
    .where(
      and(
        eq(s.bankTransactions.accountId, accountId),
        eq(s.bankTransactions.amountCents, amountCents),
        eq(s.bankTransactions.isPayment, false),
        isNull(s.bankTransactions.entryId),
      ),
    );
  const bank = hidden.find((h) => near(h.date, date));
  if (!bank) return;
  const entryId = await createEntryFromBank(db, bank);
  await db.update(s.bankTransactions).set({ entryId }).where(eq(s.bankTransactions.id, bank.id));
}

export async function undoReconciliation(db: Database, entryId: number) {
  await db.transaction(async (tx) => {
    const [link] = await tx.select().from(s.reconciliations).where(eq(s.reconciliations.entryId, entryId));
    if (!link) return;
    const [bank] = await tx.select().from(s.bankTransactions).where(eq(s.bankTransactions.id, link.bankTransactionId));
    await tx.delete(s.reconciliations).where(eq(s.reconciliations.id, link.id));
    const [manual] = await tx.select().from(s.entries).where(eq(s.entries.id, entryId));
    await tx.update(s.entries).set(link.previous).where(eq(s.entries.id, entryId));
    if (manual?.type === 'transfer') {
      await restoreIncomingSide(tx, manual.toAccountId!, Math.abs(bank!.amountCents), bank!.date);
    }
    const created = await createEntryFromBank(tx, bank!);
    await tx.update(s.bankTransactions).set({ entryId: created }).where(eq(s.bankTransactions.id, bank!.id));
  });
}

export async function createEntryFromBank(db: Db, bank: typeof s.bankTransactions.$inferSelect): Promise<number> {
  const type = bank.amountCents < 0 ? ('expense' as const) : ('income' as const);
  const entry = { type, date: bank.date, accountId: bank.accountId };
  const [row] = await db
    .insert(s.entries)
    .values({
      id: await idFor(db, s.entries, 'bank-entry', bank.pluggyId),
      ...entry,
      description: bank.description,
      amountCents: Math.abs(bank.amountCents),
      paid: true,
      invoiceMonth: await invoiceMonthOfEntry(db, entry),
      installmentNumber: bank.installmentNumber,
      installmentTotal: bank.installmentTotal,
      source: 'bank',
    })
    .returning({ id: s.entries.id });
  return row!.id;
}

/**
 * Pagamento de fatura ou transferência entre contas suas: a saída vira transferência
 * e a entrada correspondente no destino (se importada) é descartada.
 */
export async function markAsTransfer(db: Database, entryId: number, toAccountId: number) {
  await db.transaction(async (tx) => {
    const [entry] = await tx.select().from(s.entries).where(eq(s.entries.id, entryId));
    if (!entry || entry.type !== 'expense' || entry.accountId === toAccountId) throw new Error('Escolha uma saída da conta');
    const next = { type: 'transfer' as const, toAccountId, categoryId: null, categorySource: null, categorySetAt: null };
    await tx
      .update(s.entries)
      .set({ ...next, invoiceMonth: await invoiceMonthOfEntry(tx, { ...entry, ...next }), paid: true })
      .where(eq(s.entries.id, entryId));
    await dropIncomingSide(tx, toAccountId, entry.amountCents, entry.date);
  });
}

/** O outro lado veio do banco: ao mexer na transferência, ele precisa ser escondido ou devolvido. */
async function fromBank(db: Db, entry: typeof s.entries.$inferSelect) {
  if (entry.source === 'bank') return true;
  const [link] = await db.select().from(s.reconciliations).where(eq(s.reconciliations.entryId, entry.id));
  return Boolean(link);
}

/** Troca o cartão pago ou a conta que recebeu. `invoiceMonth` só quando você escolheu a fatura. */
export async function setDestination(db: Database, entryId: number, toAccountId: number, scope: Scope = 'one', invoiceMonth?: string | null) {
  await db.transaction(async (tx) => {
    const [entry] = await tx.select().from(s.entries).where(eq(s.entries.id, entryId));
    if (!entry || entry.type !== 'transfer') throw new Error('Lançamento não encontrado');
    for (const target of await scoped(tx, entry, scope)) {
      if (target.toAccountId === toAccountId) continue;
      if (target.accountId === toAccountId) throw new Error('Origem e destino precisam ser diferentes');
      const month = await invoiceMonthOfEntry(tx, { ...target, toAccountId });
      await tx
        .update(s.entries)
        .set({ toAccountId, invoiceMonth: target.id === entry.id && invoiceMonth ? invoiceMonth : month })
        .where(eq(s.entries.id, target.id));
      if (await fromBank(tx, target)) {
        await restoreIncomingSide(tx, target.toAccountId!, target.amountCents, target.date);
        await dropIncomingSide(tx, toAccountId, target.amountCents, target.date);
      }
    }
    if (entry.recurrenceId && scope !== 'one') {
      await tx.update(s.recurrences).set({ toAccountId }).where(eq(s.recurrences.id, entry.recurrenceId));
    }
  });
}

/** Não era pagamento nem transferência: volta a ser despesa, e a sincronização respeita. */
export async function unmarkTransfer(db: Database, entryId: number) {
  await db.transaction(async (tx) => {
    const [entry] = await tx.select().from(s.entries).where(eq(s.entries.id, entryId));
    if (!entry || entry.type !== 'transfer') throw new Error('Lançamento não encontrado');
    const next = { type: 'expense' as const, toAccountId: null };
    await tx
      .update(s.entries)
      // sem data: é decisão sua, mas não ensina "sem categoria" aos próximos
      .set({ ...next, categorySource: 'user', categorySetAt: null, invoiceMonth: await invoiceMonthOfEntry(tx, { ...entry, ...next }) })
      .where(eq(s.entries.id, entryId));
    // conciliado continua ligado ao banco: sobra um lançamento só
    if (await fromBank(tx, entry)) await restoreIncomingSide(tx, entry.toAccountId!, entry.amountCents, entry.date);
  });
}