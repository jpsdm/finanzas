import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { openDb, type Database } from '@finanzas/core/db/node';
import * as s from '@finanzas/core/db/schema';
import { planSplit, splitDraft } from '@finanzas/core/domain/rules';
import { saveEntry, receiveShare, type SplitPerson } from '@finanzas/core/features/manage';
import { loadAll, monthTotals } from '@finanzas/core/features/reports';
import { listShares, settle, undoSettlements } from '@finanzas/core/features/sharing';

const files: string[] = [];
let db: Database;
let account: number;
let ana: number;
let bia: number;

beforeEach(async () => {
  const file = join(tmpdir(), `finanzas-${randomUUID()}.db`);
  files.push(file);
  db = await openDb(`file:${file}`);
  account = (await db.insert(s.accounts).values({ name: 'Conta', kind: 'account' }).returning())[0]!.id;
  [ana, bia] = (await db.insert(s.people).values([{ name: 'Ana' }, { name: 'Bia' }]).returning()).map((p) => p.id) as [number, number];
});
afterAll(() => files.forEach((f) => { try { rmSync(f); } catch {} }));

const save = (people: SplitPerson[], extra: Partial<Parameters<typeof saveEntry>[1]> = {}) =>
  saveEntry(db, { type: 'expense', description: 'Jantar', amountCents: 15000, date: '2027-01-10', accountId: account, paid: true, people, ...extra });
const person = (personId: number, cashCents?: number, cover?: string): SplitPerson => ({ personId, amountCents: 0, cashCents, cover });
const owed = async () => (await listShares(db)).map((x) => [x.person.name, x.amountCents, x.paidCents, x.openCents]);
const totals = async () => monthTotals(await loadAll(db), '2027-01');
const pix = async (amountCents: number) =>
  (await db.insert(s.entries).values({ type: 'income', description: 'Pix', amountCents, date: '2027-01-12', accountId: account, paid: true, source: 'bank' }).returning())[0]!.id;

describe('dinheiro na divisão', () => {
  it('quem paga a mais fica com essa parte e os outros pagam menos', async () => {
    await save([person(ana, 6000), person(bia, 0)]);
    expect(await owed()).toEqual([['Ana', 6000, 6000, 0], ['Bia', 4500, 0, 4500]]);
    expect(await totals()).toMatchObject({ expense: 4500, income: 0 });
  });

  it('pagar menos que a parte é pagamento parcial', async () => {
    await save([person(ana, 2000), person(bia, 0)]);
    expect(await owed()).toEqual([['Ana', 5000, 2000, 3000], ['Bia', 5000, 0, 5000]]);
  });

  it('a sobra pode inteirar outra pessoa, sem mudar as partes', async () => {
    await save([person(ana, 6000, 'Bia'), person(bia, 4000)]);
    const shares = await listShares(db);
    expect(await owed()).toEqual([['Ana', 5000, 5000, 0], ['Bia', 5000, 5000, 0]]);
    expect(shares[1]!.coveredBy).toEqual([{ name: 'Ana', cents: 1000 }]);
    expect(await totals()).toMatchObject({ expense: 5000, income: 0 });
  });

  it('dois pagantes em cascata e dinheiro demais', () => {
    expect(planSplit(15000, [{ amountCents: 0, cashCents: 8000 }, { amountCents: 0, cashCents: 4000 }])).toMatchObject({ amounts: [8000, 4000], mine: 3000 });
    expect(planSplit(15000, [{ amountCents: 0, cashCents: 20000 }]).error).toBeDefined();
    expect(planSplit(15000, [{ amountCents: 0, cashCents: 14000, cover: 1 }, { amountCents: 0 }]).error).toBeDefined();
  });

  it('salvar de novo não duplica; mudar só o dinheiro reajusta os outros', async () => {
    const [id] = await save([person(ana, 0), person(bia, 0)]);
    await save([person(ana, 6000), person(bia, 0)], { id });
    await save([person(ana, 6000), person(bia, 0)], { id });
    expect(await owed()).toEqual([['Ana', 6000, 6000, 0], ['Bia', 4500, 0, 4500]]);
    const draft = async () => splitDraft(15000, await db.select().from(s.shares), await db.select().from(s.settlements));
    expect((await draft()).map((x) => [x.amountCents, x.cashCents])).toEqual([[0, 6000], [0, 0]]);
    await save([person(ana, 0), person(bia, 0)], { id });
    expect(await owed()).toEqual([['Ana', 5000, 0, 5000], ['Bia', 5000, 0, 5000]]);
  });

  it('o formulário reabre com quem foi inteirado, e sem o campo de dinheiro nada é apagado', async () => {
    const [id] = await save([person(ana, 6000, 'Bia'), person(bia, 4000)]);
    const draft = splitDraft(15000, await db.select().from(s.shares), await db.select().from(s.settlements));
    expect(draft[0]).toMatchObject({ cashCents: 6000, coverId: bia, amountCents: 0 });
    await save([person(ana), person(bia)], { id, description: 'Jantar de sexta' });
    expect(await owed()).toEqual([['Ana', 5000, 5000, 0], ['Bia', 5000, 5000, 0]]);
  });

  it('parcelado distribui o dinheiro da primeira parcela em diante', async () => {
    await save([person(ana, 6000), person(bia, 0)], { mode: 'installments', installments: 3 });
    const shares = await listShares(db);
    expect(shares.filter((x) => x.personId === ana).map((x) => [x.amountCents, x.openCents])).toEqual([[2000, 0], [2000, 0], [2000, 0]]);
    expect(shares.filter((x) => x.personId === bia).reduce((sum, x) => sum + x.openCents, 0)).toBe(4500);
  });
});

describe('edição e validações', () => {
  it('parcelado com dinheiro a mais continua editável', async () => {
    const [id] = await save([person(ana, 6000), person(bia, 0)], { mode: 'installments', installments: 3 });
    const mine = (await db.select().from(s.shares)).filter((x) => x.entryId === id);
    const draft = splitDraft(5000, mine, await db.select().from(s.settlements), true);
    await save(draft.map((x) => ({ personId: x.personId, amountCents: x.amountCents })), { id, amountCents: 5000, description: 'Jantar de sexta' });
    expect((await listShares(db)).filter((x) => x.personId === ana).map((x) => x.amountCents)).toEqual([2000, 2000, 2000]);
  });

  it('total menor não derruba a parte abaixo do que já veio por Pix', async () => {
    const [id] = await save([person(ana), person(bia)]);
    const [a] = await listShares(db);
    await receiveShare(db, a!.id, await pix(5000));
    await save([person(ana), person(bia)], { id, amountCents: 14000 });
    expect(await owed()).toEqual([['Ana', 5000, 5000, 0], ['Bia', 4500, 0, 4500]]);
  });

  it('inteirar alguém exige o total recebido e que ele passe da dívida', async () => {
    await save([person(ana), person(bia)]);
    const [a] = await listShares(db);
    const base = { shareIds: [a!.id], date: '2027-01-12', coverPersonId: bia, accountId: account };
    await expect(settle(db, base)).rejects.toThrow('Informe o total');
    await expect(settle(db, { ...base, amountCents: 5000 })).rejects.toThrow('precisa passar');
    expect((await listShares(db)).map((x) => x.openCents)).toEqual([5000, 5000]);
  });
});

describe('sobra no recebimento', () => {
  it.each([
    ['o de 60 primeiro', 6000, 4000],
    ['o de 40 primeiro', 4000, 6000],
  ])('Pix de 60 e de 40 quitam tudo (%s)', async (_, first, second) => {
    await save([person(ana), person(bia)]);
    const [a, b] = await listShares(db);
    for (const cents of [first, second]) {
      const income = await pix(cents);
      const share = cents === 6000 ? a! : b!;
      const other = (await listShares(db)).find((x) => x.id !== share.id)!;
      await receiveShare(db, share.id, income, { coverPersonId: cents === 6000 && other.openCents > 0 ? other.personId : undefined });
    }
    expect((await listShares(db)).map((x) => x.openCents)).toEqual([0, 0]);
    expect(await totals()).toMatchObject({ expense: 5000, income: 0 });
  });

  it('desfazer quem inteirou desfaz também a cobertura', async () => {
    await save([person(ana), person(bia)]);
    const [a] = await listShares(db);
    await settle(db, { shareIds: [a!.id], amountCents: 6000, date: '2027-01-12', coverPersonId: bia });
    expect((await listShares(db)).map((x) => x.openCents)).toEqual([0, 4000]);
    await undoSettlements(db, a!.id);
    expect((await listShares(db)).map((x) => x.openCents)).toEqual([5000, 5000]);
  });
});
