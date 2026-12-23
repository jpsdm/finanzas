import { fitPlan, isOutlier, referenceOf, savingOf } from '@finanzas/core/domain/budget-plan';
import { formatAmount, maskAmount, parsePasted } from '@finanzas/core/domain/money';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { openDb, type Database } from '@finanzas/core/db/node';
import * as s from '@finanzas/core/db/schema';
import { splitCents, parseBRL } from '@finanzas/core/domain/money';
import { invoiceMonthFor, matchScore, occurrenceDates } from '@finanzas/core/domain/rules';
import { detectBank } from '@finanzas/core/domain/banks';
import { parsePeriod, shiftPeriod } from '@finanzas/core/domain/period';
import { createEntry, deleteEntry, materializeRecurrences, updateEntry } from '@finanzas/core/features/entries';
import { pendingReconciliation, reconcile, undoReconciliation } from '@finanzas/core/features/reconciliation';
import { invoice, loadAll, monthTotals } from '@finanzas/core/features/reports';
import { forgive, listShares, settle } from '@finanzas/core/features/sharing';
import { syncConnection } from '@finanzas/core/features/sync';
import { mockClient } from '@finanzas/core/pluggy/mock';

const files: string[] = [];
let db: Database;
let bank: number;
let card: number;
const NOW = '2027-01-15';
const month = async (m = '2027-01') => monthTotals(await loadAll(db), m);

beforeEach(async () => {
  const file = join(tmpdir(), `finanzas-${randomUUID()}.db`);
  files.push(file);
  db = await openDb(`file:${file}`);
  const rows = await db
    .insert(s.accounts)
    .values([
      { name: 'Conta', kind: 'account' },
      { name: 'Cartão', kind: 'card', closingDay: 25, dueDay: 4 },
    ])
    .returning();
  [bank, card] = rows.map((r) => r.id) as [number, number];
});
afterAll(() => files.forEach((f) => { try { rmSync(f); } catch {} }));

describe('regras', () => {
  it('divide sem perder centavos', () => {
    expect(splitCents(10000, 3)).toEqual([3334, 3333, 3333]);
    expect(parseBRL('R$ 1.234,56')).toBe(123456);
  });
  it('calcula a fatura', () => {
    expect(invoiceMonthFor('2026-12-24', 25, 4)).toBe('2027-01');
    expect(invoiceMonthFor('2026-12-25', 25, 4)).toBe('2027-02');
    expect(invoiceMonthFor('2027-01-05', 3, 10)).toBe('2027-02');
  });
  it('só sugere valor diferente para o que ainda não foi pago', () => {
    const base = { id: 1, type: 'expense', accountId: 1, date: '2027-01-10' };
    const imported = { ...base, amountCents: 3240 };
    expect(matchScore({ ...base, amountCents: 3334, paid: true }, imported)).toBeNull();
    expect(matchScore({ ...base, amountCents: 3334, paid: false }, imported)).not.toBeNull();
  });
  it('mantém o dia 31 em meses curtos', () => {
    expect(occurrenceDates({ frequency: 'monthly', startDate: '2027-01-31' }, '2027-03-31')).toEqual([
      '2027-01-31', '2027-02-28', '2027-03-31',
    ]);
  });
});

describe('período e banco', () => {
  // 2027-01-13 é uma quarta-feira
  const range = (periodo: string) => {
    const p = parsePeriod({ periodo }, '2027-01-13');
    return [p.start, p.end];
  };
  it('calcula as opções do seletor', () => {
    expect(range('semana')).toEqual(['2027-01-10', '2027-01-16']);
    expect(range('15d')).toEqual(['2026-12-30', '2027-01-13']);
    expect(range('fds')).toEqual(['2027-01-09', '2027-01-10']);
    expect(range('mes')).toEqual(['2027-01-01', '2027-01-31']);
    expect(parsePeriod({ periodo: 'fds' }, '2027-01-17').start).toBe('2027-01-16');
  });
  it('setas andam pelo tamanho do período e o intervalo invertido é corrigido', () => {
    const p = parsePeriod({ periodo: 'intervalo', de: '2027-01-10', ate: '2027-01-05' }, '2027-01-13');
    expect([p.start, p.end]).toEqual(['2027-01-05', '2027-01-10']);
    expect(shiftPeriod(p, 1)).toEqual({ periodo: 'intervalo', de: '2027-01-11', ate: '2027-01-16' });
    expect(shiftPeriod(parsePeriod({ periodo: 'fds' }, '2027-01-13'), -1)).toMatchObject({ de: '2027-01-02', ate: '2027-01-03' });
  });
  it('detecta o banco por código ou nome', () => {
    expect(detectBank({ names: ['Conta Corrente'], transferNumbers: ['237/1234/5-6'] })?.name).toBe('Bradesco');
    expect(detectBank({ names: ['Nu Pagamentos'], transferNumbers: ['0001/12345-0'] })?.name).toBe('Nubank');
  });
});

describe('parcelas e contas fixas', () => {
  it('R$100 em 3x soma 100,00, uma fatura por mês', async () => {
    await createEntry(db, { type: 'expense', description: 'Loja', amountCents: 10000, date: '2027-01-10', accountId: card, installments: 3 });
    const rows = await db.select().from(s.entries).orderBy(s.entries.date);
    expect(rows.map((r) => r.amountCents)).toEqual([3334, 3333, 3333]);
    expect(rows.map((r) => r.invoiceMonth)).toEqual(['2027-02', '2027-03', '2027-04']);
  });
  it('não recria ocorrência excluída e edita esta e as próximas', async () => {
    const ids = await createEntry(db, { type: 'expense', description: 'Aluguel', amountCents: 100000, date: '2027-01-05', accountId: bank, repeat: 'monthly' });
    await updateEntry(db, ids[0]!, { paid: true });
    await deleteEntry(db, ids[2]!);
    await materializeRecurrences(db, NOW);
    await updateEntry(db, ids[1]!, { amountCents: 120000 }, 'following');
    const rows = await db.select().from(s.entries).orderBy(s.entries.date);
    expect(rows[0]!.amountCents).toBe(100000);
    expect(rows[1]!.amountCents).toBe(120000);
    expect(rows.some((r) => r.date === '2027-03-05')).toBe(false);
  });
});

describe('edição de séries', () => {
  it('mudar só a categoria de todas as parcelas preserva os centavos', async () => {
    const ids = await createEntry(db, { type: 'expense', description: 'Loja', amountCents: 10000, date: '2027-01-10', accountId: card, installments: 3 });
    const [category] = await db.select().from(s.categories);
    await updateEntry(db, ids[1]!, { categoryId: category!.id }, 'all');
    const rows = await db.select().from(s.entries);
    expect(rows.reduce((sum, r) => sum + r.amountCents, 0)).toBe(10000);
    expect(rows.every((r) => r.categoryId === category!.id)).toBe(true);
  });
  it('novo dia em esta e as próximas vale para os meses gerados depois, sem duplicar', async () => {
    const ids = await createEntry(db, { type: 'expense', description: 'Luz', amountCents: 100, date: '2027-01-05', accountId: bank, repeat: 'monthly' });
    await updateEntry(db, ids[2]!, { date: '2027-03-20' }, 'following');
    await materializeRecurrences(db, '2028-06-01');
    const dates = (await db.select().from(s.entries).orderBy(s.entries.date)).map((r) => r.date);
    expect(dates.slice(0, 4)).toEqual(['2027-01-05', '2027-02-05', '2027-03-20', '2027-04-20']);
    expect(dates.at(-1)!.endsWith('-20')).toBe(true);
    expect(new Set(dates.map((d) => d.slice(0, 7))).size).toBe(dates.length);
  });
});

describe('compra dividida', () => {
  it('R$150 em 3: despesa 50, fatura 150, receita 0 após os PIX', async () => {
    const people = await db.insert(s.people).values([{ name: 'Ana' }, { name: 'Bia' }]).returning();
    await createEntry(db, {
      type: 'expense', description: 'Ingressos', amountCents: 15000, date: '2027-01-10', accountId: card,
      shares: people.map((p) => ({ personId: p.id, amountCents: 5000 })),
    });
    const shares = await listShares(db);
    await settle(db, { shareIds: [shares[0]!.id], accountId: bank, date: '2027-01-12' });
    const [pix] = await db.insert(s.entries).values({ type: 'income', description: 'PIX', amountCents: 5000, date: '2027-01-13', accountId: bank, paid: true }).returning();
    await settle(db, { shareIds: [shares[1]!.id], incomeEntryId: pix!.id, date: '2027-01-13' });
    expect(await month()).toEqual({ income: 0, expense: 5000 });
    expect(invoice(await loadAll(db), card, '2027-02').total).toBe(15000);
    expect((await listShares(db)).every((x) => x.openCents === 0)).toBe(true);
  });
  it('perdoar devolve o valor para a sua despesa', async () => {
    const [p] = await db.insert(s.people).values({ name: 'Caio' }).returning();
    await createEntry(db, { type: 'expense', description: 'X', amountCents: 9000, date: '2027-01-10', accountId: bank, shares: [{ personId: p!.id, amountCents: 3000 }] });
    await forgive(db, (await listShares(db))[0]!.id);
    expect((await month()).expense).toBe(9000);
  });
});

describe('banco', () => {
  const connect = async () => {
    const [c] = await db.insert(s.connections).values({ itemId: 'item', name: 'x' }).returning();
    await syncConnection(db, mockClient(NOW), c!.id, NOW);
    return c!.id;
  };
  it('sincronizar duas vezes não cria nada novo', async () => {
    const id = await connect();
    const count = (await db.select().from(s.entries)).length;
    expect((await syncConnection(db, mockClient(NOW), id, NOW)).created).toBe(0);
    expect((await db.select().from(s.entries)).length).toBe(count);
    expect((await db.select().from(s.accounts)).length).toBe(4);
  });
  it('conciliar não conta duas vezes e desfazer restaura', async () => {
    const id = await connect();
    const [remote] = await db.select().from(s.accounts).where(eq(s.accounts.pluggyAccountId, 'mock-bank'));
    const before = await month();
    const [manual] = await createEntry(db, { type: 'expense', description: 'Minha internet', amountCents: 9990, date: '2027-01-10', accountId: remote!.id });
    const doubled = await month();
    expect(doubled.expense).toBe(before.expense + 9990);
    const pending = await pendingReconciliation(db);
    const txId = pending.suggestions.get(manual!)!;
    await reconcile(db, txId, manual!);
    expect(await month()).toEqual(before);
    await syncConnection(db, mockClient(NOW), id, NOW);
    expect(await month()).toEqual(before);
    await undoReconciliation(db, manual!);
    expect(await month()).toEqual(doubled);
  });
  it('pagamento informado à mão não conta duas vezes com o débito do banco', async () => {
    await connect();
    const [remote] = await db.select().from(s.accounts).where(eq(s.accounts.pluggyAccountId, 'mock-bank'));
    const before = await month();
    const [manual] = await createEntry(db, { type: 'transfer', description: 'Fatura', amountCents: 9990, date: '2027-01-12', accountId: remote!.id, toAccountId: card, paid: true });
    const txId = (await pendingReconciliation(db)).suggestions.get(manual!)!;
    await reconcile(db, txId, manual!);
    expect((await month()).expense).toBe(before.expense - 9990);
    await undoReconciliation(db, manual!);
    expect(await month()).toEqual(before);
  });
  it('pagar fatura não muda a despesa do mês', async () => {
    await createEntry(db, { type: 'expense', description: 'Compra', amountCents: 5000, date: '2026-12-10', accountId: card });
    const before = await month();
    await createEntry(db, { type: 'transfer', description: 'Pagamento', amountCents: 5000, date: '2027-01-04', accountId: bank, toAccountId: card, paid: true });
    expect(await month()).toEqual(before);
    expect(invoice(await loadAll(db), card, '2027-01').open).toBe(0);
  });
});

describe('campo de dinheiro', () => {
  it('digitando, os números entram pelos centavos', () => {
    expect(['1', '0,012', '0,123', '1.234,5'].map((x) => maskAmount(x))).toEqual(['0,01', '0,12', '1,23', '123,45']);
    expect(maskAmount('0,0', true)).toBe('');
    expect(maskAmount('0')).toBe('0,00');
    expect(maskAmount('-')).toBe('-');
    expect(maskAmount('-5')).toBe('-0,05');
  });

  it.each([
    ['R$ 1.234,56', 123456],
    ['1234.56', 123456],
    ['1,234.5', 123450],
    ['1500', 150000],
    ['1.500', 150000],
    ['- R$ 12,30', -1230],
    [' 89,9\n', 8990],
  ])('colar "%s"', (text, cents) => {
    expect(parsePasted(text)).toBe(cents);
    expect(parseBRL(formatAmount(cents))).toBe(cents);
  });

  it('texto sem número é ignorado', () => expect(parsePasted('abc')).toBeNull());
});

describe('sugestão de limites', () => {
  const cat = (id: number, referenceCents: number, floorCents = 0, currentCents = floorCents) => ({
    id, name: `c${id}`, referenceCents, currentCents, floorCents, fixedCents: 0,
  });

  it('fecha no teto sem passar abaixo do comprometido nem aceitar absurdos', () => {
    const fit = fitPlan([cat(1, 100000, 100000), cat(2, 60000), cat(3, 40000)], new Map([[1, 0], [2, 9e9], [3, 30000], [99, 500]]), 170000, false);
    expect(fit.limits.get(1)).toBe(100000);
    expect([...fit.limits.values()].reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(170000);
    expect(fit.limits.get(2)!).toBeLessThanOrEqual(60000);
    expect(fit.limits.has(99)).toBe(false);
    expect(fit.feasible).toBe(true);
  });

  it('avisa quando o comprometido já passa da meta', () => {
    const fit = fitPlan([cat(1, 100000, 90000), cat(2, 50000, 20000)], new Map(), 80000, false);
    expect(fit).toMatchObject({ feasible: false, leastCents: 110000 });
    expect([...fit.limits.values()]).toEqual([90000, 20000]);
  });

  it('mês fora da curva não serve de base', () => {
    expect(isOutlier([410000, 132000, 138000])).toBe(true);
    expect(isOutlier([150000, 132000, 138000])).toBe(false);
    expect(referenceOf([410000, 132000, 138000], true)).toBe(138000);
    expect(savingOf({ basis: 'spending', unit: 'percent', amount: 10 }, 138000, 0)).toBe(13800);
    expect(() => savingOf({ basis: 'income', unit: 'percent', amount: 100 }, 1, 1)).toThrow('menor que 100');
  });
});

describe('sincronizar não mexe no que já existe', () => {
  type Tx = Awaited<ReturnType<ReturnType<typeof mockClient>['transactions']>>[number];
  const buy: Tx = { id: 'p1', date: '2027-01-10T15:00:00.000Z', description: 'Mercado Exemplo', amount: -50, type: 'DEBIT', status: 'PENDING' };
  const setup = async () => {
    const [c] = await db.insert(s.connections).values({ itemId: 'keep', name: 'x' }).returning();
    const base = mockClient(NOW);
    const [bankAccount] = await base.accounts('keep');
    return (txs: Tx[]) =>
      syncConnection(db, { ...base, accounts: async () => [bankAccount!], transactions: async () => txs }, c!.id, NOW, null);
  };
  const imported = async () => (await db.select().from(s.entries)).filter((e) => e.source === 'bank');

  it('pendente que some e volta continua o mesmo lançamento, com a sua categoria, e não conta como nova', async () => {
    const sync = await setup();
    expect((await sync([buy])).created).toBe(1);
    const [entry] = await imported();
    const food = (await db.select().from(s.categories).where(eq(s.categories.name, 'Alimentação')))[0]!.id;
    await updateEntry(db, entry!.id, { categoryId: food });
    expect((await sync([])).created).toBe(0);
    expect((await sync([buy])).created).toBe(0);
    expect(await imported()).toMatchObject([{ id: entry!.id, categoryId: food }]);
  });

  it('o banco mudar valor ou data não altera a despesa já importada', async () => {
    const sync = await setup();
    await sync([buy]);
    const before = await imported();
    const result = await sync([{ ...buy, amount: -53, date: '2027-01-11T15:00:00.000Z', status: 'POSTED' }]);
    expect(result).toMatchObject({ created: 0, history: 0, ai: 0, pending: 0 });
    expect(await imported()).toEqual(before);
  });

  it('confirmação com outro id e outro valor substitui só a pendente que você não editou', async () => {
    const sync = await setup();
    await sync([buy]);
    const confirmed: Tx = { ...buy, id: 'p2', amount: -52, status: 'POSTED' };
    expect((await sync([confirmed])).created).toBe(0);
    expect(await imported()).toMatchObject([{ amountCents: 5200 }]);
  });
});
