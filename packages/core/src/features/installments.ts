import { and, eq, gt, inArray } from 'drizzle-orm';
import type { Database } from '@finanzas/core/db/types';
import * as s from '@finanzas/core/db/schema';
import { addMonths } from '@finanzas/core/domain/dates';
import { normalizeDescription } from '@finanzas/core/domain/merchant';
import { invoiceMonthOfEntry } from './entries';

type Entry = typeof s.entries.$inferSelect;

/** Descrição que veio do banco para cada lançamento (você pode ter renomeado). */
export async function bankDescriptions(db: Database): Promise<Map<number, string>> {
  const linked = await db.select().from(s.bankTransactions);
  const byId = new Map(linked.map((t) => [t.id, t.description]));
  const result = new Map(linked.flatMap((t) => (t.entryId ? [[t.entryId, t.description] as const] : [])));
  for (const r of await db.select().from(s.reconciliations)) {
    const description = byId.get(r.bankTransactionId);
    if (description) result.set(r.entryId, description);
  }
  return result;
}

const months = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7));

/** O banco manda cada parcela solta: junta as da mesma compra para editar em conjunto. */
export async function groupImportedInstallments(db: Database, accountIds: number[]) {
  if (!accountIds.length) return;
  const rows = await db
    .select()
    .from(s.entries)
    .where(and(inArray(s.entries.accountId, accountIds), eq(s.entries.source, 'bank'), gt(s.entries.installmentTotal, 1)))
    .orderBy(s.entries.date, s.entries.installmentNumber, s.entries.id);
  const descriptions = await bankDescriptions(db);
  const bucket = (e: Entry) =>
    `${e.accountId}|${e.installmentTotal}|${normalizeDescription(descriptions.get(e.id) ?? e.description)}`;

  const groups = new Map<string, { id: string; items: Entry[] }[]>();
  const add = (e: Entry, id: string) => {
    const list = groups.get(bucket(e)) ?? [];
    const group = list.find((g) => g.id === id);
    if (group) group.items.push(e);
    else list.push({ id, items: [e] });
    groups.set(bucket(e), list);
  };
  for (const e of rows) if (e.groupId) add(e, e.groupId);

  for (const e of rows.filter((r) => !r.groupId)) {
    const match = groups.get(bucket(e))?.find(
      (g) =>
        !g.items.some((x) => x.installmentNumber === e.installmentNumber) &&
        g.items.some((x) => {
          const step = e.installmentNumber! - x.installmentNumber!;
          // o banco pode datar todas na compra ou uma por mês
          return (
            Math.abs(x.amountCents - e.amountCents) <= e.installmentTotal! &&
            (x.date === e.date ||
              months(e.date) - months(x.date) === step ||
              (!!x.invoiceMonth && !!e.invoiceMonth && months(e.invoiceMonth) - months(x.invoiceMonth) === step))
          );
        }),
    );
    const id = match?.id ?? crypto.randomUUID();
    add(e, id);
    await db.update(s.entries).set({ groupId: id }).where(eq(s.entries.id, e.id));
  }

  for (const list of groups.values()) for (const group of list) await spreadInvoices(db, group.items);
}

/**
 * Quando o banco data todas as parcelas no dia da compra, a data joga todas na mesma fatura:
 * cada uma vai para o mês seguinte ao da anterior. O que veio da fatura do banco fica.
 */
async function spreadInvoices(db: Database, items: Entry[]) {
  for (const e of items) {
    const samePurchase = items.some((x) => x.date === e.date && x.installmentNumber !== e.installmentNumber);
    if (!samePurchase || !e.installmentNumber || e.installmentNumber < 2) continue;
    const byDate = await invoiceMonthOfEntry(db, e);
    if (!byDate || e.invoiceMonth !== byDate) continue;
    await db
      .update(s.entries)
      .set({ invoiceMonth: addMonths(byDate, e.installmentNumber - 1) })
      .where(eq(s.entries.id, e.id));
  }
}
