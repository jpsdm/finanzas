import { and, eq, inArray } from 'drizzle-orm';
import type { Database, Db } from '@finanzas/core/db/types';
import * as s from '@finanzas/core/db/schema';
import { isPixCredit, matchPix, sameRecipient, type Leg } from '@finanzas/core/domain/pix';
import type { Entry } from './entries';

async function load(db: Db) {
  const accounts = new Map((await db.select().from(s.accounts)).map((a) => [a.id, a]));
  const entries = await db.select().from(s.entries);
  const bank = await db.select().from(s.bankTransactions);
  // o texto do banco, mesmo que você tenha renomeado o lançamento
  const original = new Map(bank.flatMap((t) => (t.entryId ? [[t.entryId, t.description] as const] : [])));
  const leg = (e: Entry, cents = e.amountCents): Leg => ({
    id: e.id,
    date: e.date,
    cents,
    accountId: e.accountId,
    description: original.get(e.id) ?? e.description,
    connectionId: accounts.get(e.accountId)!.connectionId,
  });
  const reconciled = new Set((await db.select().from(s.reconciliations)).map((r) => r.entryId));
  const settled = new Set((await db.select().from(s.settlements)).flatMap((x) => (x.incomeEntryId ? [x.incomeEntryId] : [])));
  const linked = new Set(entries.flatMap((e) => (e.pixEntryId ? [e.pixEntryId] : [])));
  const taken = new Set(entries.flatMap((e) => (e.groupId && linked.has(e.id) ? [e.groupId] : [])));

  const onAccount = entries.filter((e) => e.source === 'bank' && !e.pixEntryId && accounts.get(e.accountId)!.kind === 'account');
  return {
    leg,
    incomes: onAccount.filter(
      (e) => e.type === 'income' && !settled.has(e.id) && !reconciled.has(e.id) && isPixCredit(leg(e).description),
    ),
    outs: onAccount.filter((e) => e.type === 'expense'),
    /** compras no cartão ainda sem Pix; parcelada vale pelo total, na primeira parcela */
    charges: entries
      .filter(
        (e) =>
          e.type === 'expense' &&
          accounts.get(e.accountId)!.kind === 'card' &&
          !linked.has(e.id) &&
          !(e.groupId && taken.has(e.groupId)) &&
          (e.installmentNumber ?? 1) === 1,
      )
      .map((e) => leg(e, e.amountCents * (e.installmentTotal ?? 1))),
  };
}

/** Liga as duas movimentações da conta à compra do cartão, que passa a ser o único gasto. */
async function link(db: Db, incomeId: number, outId: number, chargeId: number) {
  const rows = await db.select().from(s.entries).where(inArray(s.entries.id, [outId, chargeId]));
  const out = rows.find((e) => e.id === outId)!;
  const charge = rows.find((e) => e.id === chargeId)!;
  const shares = await db.select().from(s.shares).where(inArray(s.shares.entryId, [outId, chargeId]));
  const mine = shares.filter((x) => x.entryId === outId);
  // divisão nas duas pontas, ou maior que a parcela: só você sabe qual vale
  if (mine.length && (mine.length < shares.length || mine.reduce((sum, x) => sum + x.amountCents, 0) > charge.amountCents)) {
    return false;
  }
  // o que você decidiu na saída da conta passa para a compra
  if (mine.length) await db.update(s.shares).set({ entryId: chargeId }).where(eq(s.shares.entryId, outId));
  if (out.categorySource === 'user' && charge.categorySource !== 'user') {
    await db
      .update(s.entries)
      .set({ categoryId: out.categoryId, categorySource: 'user', categorySetAt: out.categorySetAt })
      .where(eq(s.entries.id, chargeId));
  }
  const tags = await db.select().from(s.entryTags).where(eq(s.entryTags.entryId, outId));
  if (tags.length) {
    await db.insert(s.entryTags).values(tags.map((t) => ({ entryId: chargeId, tagId: t.tagId }))).onConflictDoNothing();
  }
  await db
    .update(s.entries)
    .set({ pixEntryId: chargeId, pixSeparate: false })
    .where(inArray(s.entries.id, [incomeId, outId]));
  return true;
}

/** Junta os Pix no crédito sem ambiguidade. Os que você separou ficam separados. */
export async function linkPix(db: Database): Promise<number> {
  return db.transaction(async (tx) => {
    const { leg, incomes, outs, charges } = await load(tx);
    const open = incomes.filter((e) => !e.pixSeparate).map((e) => leg(e));
    if (!open.length) return 0;
    let done = 0;
    for (const x of matchPix(open, outs.map((e) => leg(e)), charges)) {
      if (await link(tx, x.incomeId, x.outId, x.chargeId)) done++;
    }
    return done;
  });
}

/** Compras do cartão que você pode escolher para uma entrada que ficou sem par. */
export async function pixCandidates(db: Db) {
  const { leg, incomes, charges } = await load(db);
  return new Map(
    incomes.map((income) => {
      const pix = leg(income);
      const gap = (c: Leg) => Math.abs(Date.parse(c.date) - Date.parse(pix.date)) / 86_400_000;
      return [income.id, charges.filter((c) => c.cents >= pix.cents && gap(c) <= 5).sort((a, b) => gap(a) - gap(b) || a.cents - b.cents)];
    }),
  );
}

export async function joinPix(db: Database, incomeId: number, chargeId: number) {
  await db.transaction(async (tx) => {
    const { leg, incomes, outs, charges } = await load(tx);
    const income = incomes.find((e) => e.id === incomeId);
    const charge = charges.find((c) => c.id === chargeId);
    if (!income || !charge || charge.cents < income.amountCents) throw new Error('Escolha a compra do cartão');
    const pix = leg(income);
    const gap = (e: Entry) => Math.abs(Date.parse(e.date) - Date.parse(income.date)) / 86_400_000;
    const named = (e: Entry) => Number(sameRecipient(leg(e).description, charge.description));
    const out = outs
      .filter((e) => e.accountId === pix.accountId && e.amountCents === pix.cents && gap(e) <= 3)
      .sort((a, b) => named(b) - named(a) || gap(a) - gap(b))[0];
    if (!out) throw new Error('Não achei a saída desse mesmo valor na conta');
    if (!(await link(tx, incomeId, out.id, chargeId))) {
      throw new Error('A saída e a compra têm divisões diferentes: remova uma antes de juntar');
    }
  });
}

export async function splitPix(db: Database, chargeId: number) {
  await db
    .update(s.entries)
    .set({ pixSeparate: true })
    .where(and(eq(s.entries.pixEntryId, chargeId), eq(s.entries.type, 'income')));
  await db
    .update(s.entries)
    .set({ pixEntryId: null })
    .where(eq(s.entries.pixEntryId, chargeId));
}
