import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { openDb, type Database } from '@finanzas/core/db/node';
import * as s from '@finanzas/core/db/schema';
import { isPixCredit, sameRecipient } from '@finanzas/core/domain/pix';
import { deleteEntry } from '@finanzas/core/features/entries';
import { joinPix, linkPix, splitPix } from '@finanzas/core/features/pix';
import { loadAll, monthTotals } from '@finanzas/core/features/reports';
import { incomeAvailable } from '@finanzas/core/features/sharing';

const files: string[] = [];
let db: Database;
let account: number;
let card: number;
let n = 0;

beforeEach(async () => {
  const file = join(tmpdir(), `finanzas-${randomUUID()}.db`);
  files.push(file);
  db = await openDb(`file:${file}`);
  account = (await db.insert(s.accounts).values({ name: 'Conta', kind: 'account' }).returning())[0]!.id;
  card = (await db.insert(s.accounts).values({ name: 'Cartão', kind: 'card', closingDay: 25, dueDay: 4 }).returning())[0]!.id;
});
afterAll(() => files.forEach((f) => { try { rmSync(f); } catch {} }));

async function bank(accountId: number, type: 'income' | 'expense', cents: number, description: string, date = '2026-03-10') {
  const [entry] = await db.insert(s.entries).values({ type, description, amountCents: cents, date, accountId, source: 'bank', paid: true }).returning();
  await db.insert(s.bankTransactions).values({ pluggyId: `t${n++}`, accountId, date, amountCents: type === 'income' ? cents : -cents, description, status: 'POSTED', entryId: entry!.id });
  return entry!.id;
}
const credit = (cents: number) => bank(account, 'income', cents, 'Valor adicionado na conta por cartão de crédito | Valor adicionado para PIX no Crédito');
const sent = (cents: number, name = 'Fulano de Tal Ficticio') => bank(account, 'expense', cents, `Transferência enviada|${name}`);
const charged = (cents: number, name = 'Fulano de Tal Ficticio') => bank(card, 'expense', cents, name);
const entry = async (id: number) => (await db.select().from(s.entries).where(eq(s.entries.id, id)))[0]!;
const totals = async () => monthTotals(await loadAll(db), '2026-03');

describe('pix no crédito', () => {
  it('reconhece a entrada e o destinatário', () => {
    expect(isPixCredit('Valor adicionado na conta por cartão de crédito | Valor adicionado para PIX no Crédito')).toBe(true);
    expect(isPixCredit('Transferência enviada|Fulano')).toBe(false);
    expect(sameRecipient('Transferência enviada|Fulano de Tal Ficticio', 'FULANO DE TAL FIC')).toBe(true);
    expect(sameRecipient('Transferência enviada|Fulano de Tal', 'Beltrano')).toBe(false);
  });

  it('conta só a compra do cartão e não repete', async () => {
    const [income, out, charge] = [await credit(3675), await sent(3675), await charged(4365)];
    expect(await totals()).toEqual({ income: 3675, expense: 8040 });
    expect(await linkPix(db)).toBe(1);
    expect(await linkPix(db)).toBe(0);
    expect(await totals()).toEqual({ income: 0, expense: 4365 });
    expect([(await entry(income)).pixEntryId, (await entry(out)).pixEntryId]).toEqual([charge, charge]);
    expect(await incomeAvailable(db)).toEqual([]);
  });

  it('sem a compra do cartão, nada some', async () => {
    await credit(3675);
    await sent(3675);
    expect(await linkPix(db)).toBe(0);
    expect((await totals()).expense).toBe(3675);
  });

  it('com duas compras possíveis, espera você escolher', async () => {
    const income = await credit(3675);
    await sent(3675);
    const first = await charged(4365);
    await charged(5000);
    expect(await linkPix(db)).toBe(0);
    await joinPix(db, income, first);
    expect((await entry(income)).pixEntryId).toBe(first);
  });

  it('separa dois Pix para a mesma pessoa pelo valor', async () => {
    await credit(3675);
    await credit(10000);
    const small = await sent(3675);
    const big = await sent(10000);
    const cheap = await charged(4365);
    const dear = await charged(11800);
    expect(await linkPix(db)).toBe(2);
    expect([(await entry(small)).pixEntryId, (await entry(big)).pixEntryId]).toEqual([cheap, dear]);
  });

  it('dois Pix disputando a única compra ficam como estão', async () => {
    await credit(3000);
    await credit(3675);
    await sent(3000);
    await sent(3675);
    await charged(4365);
    expect(await linkPix(db)).toBe(0);
  });

  it('separar vale até você juntar de novo; excluir a compra devolve as movimentações', async () => {
    const [income, out, charge] = [await credit(3675), await sent(3675), await charged(4365)];
    await linkPix(db);
    await splitPix(db, charge);
    expect(await linkPix(db)).toBe(0);
    await joinPix(db, income, charge);
    await deleteEntry(db, charge);
    expect((await entry(out)).pixEntryId).toBeNull();
    expect((await totals()).expense).toBe(3675);
  });

  it('leva a categoria e a divisão escolhidas na saída para a compra', async () => {
    await credit(3675);
    const out = await sent(3675);
    const charge = await charged(4365);
    const category = (await db.select().from(s.categories))[0]!.id;
    const [person] = await db.insert(s.people).values({ name: 'Ana' }).returning();
    await db.update(s.entries).set({ categoryId: category, categorySource: 'user' }).where(eq(s.entries.id, out));
    await db.insert(s.shares).values({ entryId: out, personId: person!.id, amountCents: 1000 });
    await linkPix(db);
    expect((await entry(charge)).categoryId).toBe(category);
    expect((await db.select().from(s.shares))[0]!.entryId).toBe(charge);
    expect((await totals()).expense).toBe(3365);
  });
});
