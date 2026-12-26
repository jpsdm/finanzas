import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { openDb, type Database } from '@finanzas/core/db/node';
import * as s from '@finanzas/core/db/schema';
import { bandOf, combine, factorScore } from '@finanzas/core/domain/score';
import { createEntry } from '@finanzas/core/features/entries';
import { loadAll } from '@finanzas/core/features/reports';
import { analyzeReport, loadReport, reportForAi } from '@finanzas/core/features/risk';

const files: string[] = [];
let db: Database;
let account: number;
const TODAY = '2027-06-15';

beforeEach(async () => {
  const file = join(tmpdir(), `finanzas-${randomUUID()}.db`);
  files.push(file);
  db = await openDb(`file:${file}`);
  account = (await db.insert(s.accounts).values({ name: 'Conta secreta', kind: 'account' }).returning())[0]!.id;
});
afterAll(() => files.forEach((f) => { try { rmSync(f); } catch {} }));

const add = (type: 'income' | 'expense', description: string, amountCents: number, date: string, extra: object = {}) =>
  createEntry(db, { type, description, amountCents, date, accountId: account, paid: true, ...extra });
const report = async () => loadReport(db, await loadAll(db), TODAY);
const factor = async (id: string) => (await report()).factors.find((f) => f.id === id)!;

/** janeiro (descartado) a maio: 5.000 de renda e 3.000 de gasto por mês */
async function history() {
  for (const month of ['2027-01', '2027-02', '2027-03', '2027-04', '2027-05']) {
    await add('income', 'Pagamento recebido', 500_000, `${month}-05`);
    await add('expense', 'Mercado', 300_000, `${month}-10`);
  }
}

describe('curvas do score', () => {
  it('piorar um dado nunca melhora a nota', () => {
    const falls = (values: number[]) => values.every((v, i) => i === 0 || v <= values[i - 1]!);
    const steps = Array.from({ length: 30 }, (_, i) => i / 20);
    expect(falls(steps.map(factorScore.debt))).toBe(true);
    expect(falls(steps.map(factorScore.limit))).toBe(true);
    expect(falls([0, 1, 2, 3, 4, 5].map((n) => factorScore.payments(n, 0)))).toBe(true);
    expect(falls([0, 1, 2, 3, 4, 5, 8].map((n) => factorScore.payments(0, n)))).toBe(true);
    expect(falls(steps.reverse().map(factorScore.reserve))).toBe(true);
    expect(falls(steps.map(factorScore.surplus))).toBe(true);
  });

  it('fator sem dados sai da conta e a cobertura aparece', () => {
    expect(combine({ payments: 100, debt: 100, limit: null, reserve: 100, surplus: 100 })).toEqual({ score: 1000, coverage: 0.85 });
    expect(combine({ payments: null, debt: null, limit: null, reserve: null, surplus: null }).score).toBeNull();
    expect(bandOf(1000).label).toBe('Muito forte');
    expect(bandOf(0).label).toBe('Crítico');
  });
});

describe('relatório de score e riscos', () => {
  it('banco vazio e um mês só não geram número', async () => {
    expect(await report()).toMatchObject({ score: null, months: 0, forecast: [] });
    await add('income', 'Pagamento recebido', 500_000, '2027-05-05');
    expect((await report()).score).toBeNull();
  });

  it('com histórico dá nota, capacidade e previsão em faixa', async () => {
    await history();
    const result = await report();
    expect(result.months).toBe(3 + 1);
    expect(result.score).toBeGreaterThan(700);
    expect(result.capacity).toMatchObject({ incomeCents: 500_000, expenseCents: 300_000, debtCents: 0, roomCents: 150_000 });
    expect(result.factors.find((f) => f.id === 'limit')!.score).toBeNull();
    expect(result.forecast).toHaveLength(7);
    for (const f of result.forecast) {
      expect(f.lowCents).toBeLessThanOrEqual(f.expectedCents);
      expect(f.highCents).toBeGreaterThanOrEqual(f.expectedCents);
    }
    // um mês cheio soma a renda e o gasto de costume
    expect(result.forecast[2]!.expectedCents - result.forecast[1]!.expectedCents).toBe(200_000);
  });

  it('parcela no cartão conta uma vez só', async () => {
    await history();
    const card = (await db.insert(s.accounts).values({ name: 'Cartão', kind: 'card', closingDay: 1, dueDay: 8, limitCents: 1_000_000 }).returning())[0]!.id;
    await createEntry(db, { type: 'expense', description: 'Geladeira', amountCents: 300_000, date: '2027-06-10', accountId: card, installments: 3 });
    const result = await report();
    expect(result.capacity.debtCents).toBe(100_000);
    expect(result.factors.find((f) => f.id === 'limit')!.value).toContain('30%');
  });

  it('juros e conta vencida pesam; juros recebidos não', async () => {
    await history();
    const before = (await report()).score!;
    await add('income', 'Juros da poupança', 1_000, '2027-05-20');
    expect((await factor('payments')).score).toBe(100);
    await add('expense', 'Juros de mora', 2_000, '2027-05-21');
    await add('expense', 'Conta de luz', 10_000, '2027-06-01', { paid: false });
    expect((await factor('payments')).score).toBe(60);
    const after = await report();
    expect(after.score!).toBeLessThan(before);
    expect(after.alerts.filter((a) => a.severity === 'high').length).toBeGreaterThanOrEqual(2);
  });

  it('fatura vencida sem pagamento identificado avisa, mas não derruba o score', async () => {
    await history();
    const card = (await db.insert(s.accounts).values({ name: 'Cartão', kind: 'card', closingDay: 1, dueDay: 8 }).returning())[0]!.id;
    await createEntry(db, { type: 'expense', description: 'Loja', amountCents: 20_000, date: '2027-04-10', accountId: card });
    expect((await factor('payments')).score).toBe(100);
    expect((await report()).alerts.some((a) => a.title.includes('confirme o pagamento'))).toBe(true);
  });

  const step = async () => {
    const { forecast } = await report();
    return forecast[3]!.expectedCents - forecast[2]!.expectedCents;
  };

  it('salário e conta fixa cadastrados há pouco não contam em dobro', async () => {
    await history();
    await createEntry(db, { type: 'income', description: 'Salário', amountCents: 500_000, date: '2027-07-05', accountId: account, repeat: 'monthly' });
    await createEntry(db, { type: 'expense', description: 'Aluguel', amountCents: 100_000, date: '2027-07-06', accountId: account, repeat: 'monthly' });
    expect(await step()).toBe(200_000);
  });

  it('salário já recebido no mês não soma renda de novo', async () => {
    await history();
    const before = (await report()).forecast[0]!.expectedCents;
    await add('income', 'Pagamento recebido', 500_000, '2027-06-05');
    const after = await report();
    // entrou no saldo; o que falta do mês não ganha outro salário
    expect(after.forecast[0]!.expectedCents).toBe(before);
  });

  it('receita prevista que não caiu fica fora da previsão', async () => {
    await history();
    const before = (await report()).forecast[0]!.expectedCents;
    await add('income', 'Bico', 70_000, '2027-05-30', { paid: false });
    expect((await report()).forecast[0]!.expectedCents).toBe(before);
  });

  it('em conta conectada, previsto sem baixa só avisa; "sem juros" não é atraso', async () => {
    await history();
    await db.update(s.accounts).set({ pluggyAccountId: 'ficticia', bankBalanceCents: 100_000 });
    await add('expense', 'Conta de luz', 10_000, '2027-06-01', { paid: false });
    await add('expense', 'Compra parcelada sem juros', 5_000, '2027-05-02');
    expect((await factor('payments')).score).toBe(100);
    expect((await report()).alerts.some((a) => a.title.includes('sem baixa'))).toBe(true);
  });

  it('reembolso não vira renda', async () => {
    await history();
    const person = (await db.insert(s.people).values({ name: 'Pessoa secreta' }).returning())[0]!.id;
    await add('expense', 'Ingressos', 20_000, '2027-05-12', { shares: [{ personId: person, amountCents: 10_000 }] });
    const share = (await db.select().from(s.shares))[0]!;
    const [pix] = await add('income', 'Pix', 10_000, '2027-05-13');
    await db.insert(s.settlements).values({ shareId: share.id, amountCents: 10_000, date: '2027-05-13', incomeEntryId: pix! });
    expect((await report()).capacity.incomeCents).toBe(500_000);
  });

  it('a IA recebe só números e rótulos do app', async () => {
    await history();
    await add('expense', 'Clínica sigilosa', 90_000, '2027-05-25');
    const result = await report();
    const sent = reportForAi(result);
    for (const secret of ['Clínica', 'Mercado', 'Conta secreta']) expect(sent).not.toContain(secret);
    const analysis = await analyzeReport(result, async () => 'ok {"resumo":"Vai bem.","acoes":["Guardar a sobra"]}');
    expect(analysis).toEqual({ summary: 'Vai bem.', actions: ['Guardar a sobra'] });
  });
});
