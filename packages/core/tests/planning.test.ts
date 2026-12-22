import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createClient } from '@libsql/client';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { openDb, type Database } from '@finanzas/core/db/node';
import { groupImportedInstallments } from '@finanzas/core/features/installments';
import { createEntryFromBank } from '@finanzas/core/features/reconciliation';
import * as s from '@finanzas/core/db/schema';
import { isCardPayment } from '@finanzas/core/domain/rules';
import { planCycles, reserveFor, type PlanItem, type Salary } from '@finanzas/core/domain/planning';
import { createEntry, deleteEntry, updateCardDays, updateEntry } from '@finanzas/core/features/entries';
import { createSalary, loadPlan, moveToSalary, withProjectedInstallments } from '@finanzas/core/features/planning';
import { invoice, loadAll, monthTotals } from '@finanzas/core/features/reports';

const salary = (id: number, date: string, paid = false, cents = 500000): Salary => ({ id, date, paid, cents, label: 'Salário' });
const bill = (key: string, date: string, cents: number, extra: Partial<PlanItem> = {}): PlanItem => ({
  key, label: key, date, cents: -cents, kind: 'bill', ...extra,
});

describe('ciclos por salário', () => {
  const salaries = [salary(1, '2027-01-30', true), salary(2, '2027-02-27'), salary(3, '2027-03-30')];

  it('conta do dia 10 é paga com o salário do mês anterior', () => {
    const [current, next] = planCycles(600000, salaries, [bill('aluguel', '2027-02-10', 150000), bill('luz', '2027-03-10', 10000)], '2027-02-01');
    expect(current!.lines.map((l) => l.key)).toEqual(['aluguel']);
    expect(current).toMatchObject({ start: '2027-01-30', end: '2027-02-26', leftoverCents: 450000, lastDue: '2027-02-10' });
    // o próximo salário entra antes das contas dele
    expect(next!.lines.map((l) => l.key)).toEqual(['s2', 'luz']);
    expect(next).toMatchObject({ leftoverCents: 490000, accumulatedCents: 940000 });
  });

  it('salário de hoje que não caiu entra na conta, antes das saídas', () => {
    const [current] = planCycles(1000, [salary(1, '2027-02-01')], [bill('a', '2027-02-01', 5000)], '2027-02-01');
    expect(current!.lines.map((l) => l.key)).toEqual(['s1', 'a']);
    expect(current).toMatchObject({ leftoverCents: 496000, shortOn: null });
  });

  it('sem salário anterior o ciclo começa hoje; atrasadas contam hoje', () => {
    const [current] = planCycles(1000, [salary(2, '2027-02-27')], [bill('velha', '2027-01-05', 5000)], '2027-02-01');
    expect(current).toMatchObject({ start: '2027-02-01', end: '2027-02-26', salary: null, shortOn: '2027-02-01' });
    expect(current!.lines[0]).toMatchObject({ effective: '2027-02-01', overdue: true });
  });

  it('conta passada para outro salário muda de ciclo', () => {
    const moved = bill('a', '2027-02-10', 5000, { salaryEntryId: 2 });
    const [current, next] = planCycles(0, salaries, [moved], '2027-02-01');
    expect(current!.lines).toEqual([]);
    expect(next!.lines.find((l) => l.key === 'a')).toMatchObject({ moved: true, effective: '2027-02-27' });
  });

  it('reserva dos limites proporcional aos dias, contando de hoje no mês atual', () => {
    const remaining = new Map([['2027-02', 1900], ['2027-03', 3100]]);
    // fevereiro: de 10 a 28 são os 19 dias que restam; março: 9 de 31
    expect(reserveFor({ start: '2027-01-30', end: '2027-03-09' }, remaining, '2027-02-10')).toBe(1900 + 900);
  });
});

describe('planejamento com o banco de dados', () => {
  const files: string[] = [];
  let db: Database;
  let account: number;
  let card: number;
  const today = '2027-02-01';

  beforeEach(async () => {
    const file = join(tmpdir(), `finanzas-${randomUUID()}.db`);
    files.push(file);
    db = await openDb(`file:${file}`);
    account = (await db.insert(s.accounts).values({ name: 'Conta', kind: 'account' }).returning())[0]!.id;
    card = (await db.insert(s.accounts).values({ name: 'Cartão', kind: 'card', closingDay: 25, dueDay: 5 }).returning())[0]!.id;
  });
  afterAll(() => files.forEach((f) => { try { rmSync(f); } catch {} }));

  const plan = async () => loadPlan(db, await loadAll(db), today);
  const expense = (description: string, amountCents: number, date: string, extra = {}) =>
    createEntry(db, { type: 'expense', description, amountCents, date, accountId: account, ...extra });

  it('fatura conta uma vez e inteira, mesmo dividida e com pagamento previsto', async () => {
    await createSalary(db, { amountCents: 500000, date: '2027-02-27', accountId: account });
    const person = (await db.insert(s.people).values({ name: 'Ana' }).returning())[0]!.id;
    await createEntry(db, {
      type: 'expense', description: 'Ingressos', amountCents: 15000, date: '2027-01-20', accountId: card,
      shares: [{ personId: person, amountCents: 10000 }],
    });
    await createEntry(db, { type: 'transfer', description: 'Pagamento de fatura', amountCents: 15000, date: '2027-02-05', accountId: account, toAccountId: card });
    const result = await plan();
    expect(result.cycles[0]!.lines.map((l) => [l.kind, l.cents])).toEqual([['invoice', -15000]]);
    expect(result.owedCents).toBe(10000);
  });

  it('parcelas que o banco ainda não mandou entram nas próximas faturas, sem duplicar', async () => {
    const bank = (n: number, invoiceMonth: string) =>
      db.insert(s.entries).values({
        type: 'expense', description: 'Loja', amountCents: 10000, date: `2027-0${n}-20`, accountId: card, source: 'bank',
        paid: true, invoiceMonth, groupId: 'loja', installmentNumber: n, installmentTotal: 3,
      });
    const numbers = async () =>
      withProjectedInstallments(await loadAll(db), today).entries.map((e) => [e.installmentNumber, e.invoiceMonth]).sort();
    await bank(1, '2027-02');
    expect(await numbers()).toEqual([[1, '2027-02'], [2, '2027-03'], [3, '2027-04']]);
    await bank(2, '2027-03');
    expect(await numbers()).toEqual([[1, '2027-02'], [2, '2027-03'], [3, '2027-04']]);
    expect(await db.select().from(s.entries)).toHaveLength(2);
  });

  it('conta já lançada em categoria com limite não é reservada de novo', async () => {
    await createSalary(db, { amountCents: 500000, date: '2027-02-27', accountId: account });
    const home = (await db.select().from(s.categories)).find((c) => c.name === 'Casa')!.id;
    await db.insert(s.budgets).values({ categoryId: home, month: '2027-02', limitCents: 200000 });
    await expense('Aluguel', 150000, '2027-02-10', { categoryId: home });
    const [current] = (await plan()).cycles;
    expect(current!.expenseCents).toBe(150000);
    // sobra 500,00 do limite; o ciclo vai de 01/02 a 26/02, 26 dos 28 dias
    expect(current!.reserveCents).toBe(Math.round((50000 * 26) / 28));
  });

  it('salário conciliado em outro dia move o ciclo', async () => {
    await createSalary(db, { amountCents: 500000, date: '2027-02-27', accountId: account });
    const first = (await plan()).salaries[0]!;
    await updateEntry(db, first.id, { date: '2027-02-25', paid: true });
    expect((await plan()).cycles[0]!.end).toBe('2027-02-24');
  });

  it('excluir o salário escolhido devolve a conta ao ciclo da data', async () => {
    await createSalary(db, { amountCents: 500000, date: '2027-02-27', accountId: account });
    const [id] = await expense('Internet', 12000, '2027-02-10');
    const chosen = (await plan()).salaries[0]!.id;
    await moveToSalary(db, id!, chosen);
    expect((await plan()).cycles[1]!.lines.some((l) => l.entryId === id && l.moved)).toBe(true);
    await deleteEntry(db, chosen, 'one');
    const [row] = await db.select().from(s.entries).where(eq(s.entries.id, id!));
    expect(row!.salaryEntryId).toBeNull();
    expect((await plan()).cycles[0]!.lines.map((l) => l.entryId)).toContain(id);
  });

  it('atualiza um banco da versão anterior', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mig-'));
    cpSync('packages/core/drizzle', dir, { recursive: true });
    const journal = join(dir, 'meta', '_journal.json');
    const data = JSON.parse(readFileSync(journal, 'utf8'));
    data.entries = data.entries.slice(0, 5);
    writeFileSync(journal, JSON.stringify(data));
    const url = `file:${join(dir, 'old.db').replaceAll('\\', '/')}`;
    const client = createClient({ url });
    await migrate(drizzle(client), { migrationsFolder: dir });
    await client.execute("insert into accounts (name, kind) values ('Antiga', 'account')");
    await client.execute(
      "insert into entries (type, description, amount_cents, date, account_id) values ('expense', 'Antiga', 100, '2027-01-01', 1)",
    );
    client.close();
    const upgraded = await openDb(url);
    expect((await upgraded.select().from(s.entries))[0]).toMatchObject({ description: 'Antiga', salaryEntryId: null });
  });
});

describe('contas fixas no planejamento', () => {
  it('aparecem no ciclo atual e nos seguintes', async () => {
    const db = await openDb(`file:${join(tmpdir(), `finanzas-${randomUUID()}.db`)}`);
    const account = (await db.insert(s.accounts).values({ name: 'Conta', kind: 'account' }).returning())[0]!.id;
    await createSalary(db, { amountCents: 500000, date: '2027-01-30', accountId: account });
    await createEntry(db, { type: 'expense', description: 'Aluguel', amountCents: 150000, date: '2027-02-10', accountId: account, repeat: 'monthly' });
    const { cycles } = await loadPlan(db, await loadAll(db), '2027-02-01');
    expect(cycles.slice(0, 3).map((c) => c.expenseCents)).toEqual([150000, 150000, 150000]);
  });

  it('série de salário encerrada não esconde as contas', () => {
    const [current] = planCycles(0, [salary(1, '2026-10-05', true)], [bill('a', '2027-02-10', 100)], '2027-02-01');
    expect(current!.lines.map((l) => l.key)).toEqual(['a']);
  });
});

describe('fatura do cartão', () => {
  const setup = async (closingDay = 25) => {
    const db = await openDb(`file:${join(tmpdir(), `finanzas-${randomUUID()}.db`)}`);
    const account = (await db.insert(s.accounts).values({ name: 'Conta', kind: 'account' }).returning())[0]!.id;
    const card = (await db.insert(s.accounts).values({ name: 'Cartão', kind: 'card', closingDay, dueDay: 4, pluggyAccountId: 'x' }).returning())[0]!.id;
    const buy = async (date: string, amountCents = 1000) =>
      (await createEntry(db, { type: 'expense', description: `Compra ${date}`, amountCents, date, accountId: card }))[0]!;
    const month = async (id: number) => (await db.select().from(s.entries).where(eq(s.entries.id, id)))[0]!.invoiceMonth;
    const reported = (date: string, amountCents: number) =>
      db.insert(s.bankTransactions).values({ pluggyId: randomUUID(), accountId: card, date, amountCents, description: 'Pagamento recebido', isPayment: true, status: 'POSTED' });
    const run = async () => loadPlan(db, await loadAll(db), '2026-12-22');
    return { db, account, card, buy, month, reported, run };
  };

  it('compras a partir do fechamento vão para a fatura seguinte', async () => {
    const { buy, month } = await setup();
    const ids = [await buy('2026-11-24'), await buy('2026-11-25'), await buy('2026-12-24'), await buy('2026-12-25')];
    expect(await Promise.all(ids.map(month))).toEqual(['2026-12', '2027-01', '2027-01', '2027-02']);
  });

  it('pagamento informado pelo cartão quita a fatura sem precisar da saída na conta', async () => {
    const { buy, reported, run } = await setup();
    await buy('2026-11-10', 30000);
    await buy('2026-12-01', 5000);
    expect((await run()).lateInvoices).toHaveLength(1);
    await reported('2026-12-04', 30000);
    const plan = await run();
    expect(plan.lateInvoices).toEqual([]);
    expect(plan.cycles[0]!.lines.map((l) => l.cents)).toEqual([-5000]);
  });

  it('o mesmo pagamento na conta e no cartão conta uma vez', async () => {
    const { db, account, card, buy, reported } = await setup();
    await buy('2026-11-10', 30000);
    await createEntry(db, { type: 'transfer', description: 'Pagamento', amountCents: 30000, date: '2026-12-04', accountId: account, toAccountId: card, paid: true });
    await reported('2026-12-04', 30000);
    expect(invoice(await loadAll(db), card, '2026-12')).toMatchObject({ paid: 30000, open: 0 });
  });

  it('pagamento importado como receita não vira estorno', async () => {
    const { db, card, buy } = await setup();
    await buy('2026-11-10', 30000);
    await db.insert(s.entries).values({ type: 'income', description: 'PAGAMENTO EFETUADO', amountCents: 30000, date: '2026-12-04', accountId: card, source: 'bank', paid: true, invoiceMonth: '2027-01' });
    const ledger = await loadAll(db);
    expect(invoice(ledger, card, '2026-12').open).toBe(0);
    expect(invoice(ledger, card, '2027-01').total).toBe(0);
    expect(monthTotals(ledger, '2026-12').expense).toBe(0);
  });

  it('não inventa parcela em fatura já fechada', async () => {
    const { db, card } = await setup();
    await db.insert(s.entries).values({ type: 'expense', description: 'Loja', amountCents: 100, date: '2026-10-10', accountId: card, source: 'bank', paid: true, invoiceMonth: '2026-11', groupId: 'g', installmentNumber: 1, installmentTotal: 3 });
    const months = withProjectedInstallments(await loadAll(db), '2026-12-22').entries.map((e) => e.invoiceMonth).sort();
    expect(months).toEqual(['2026-11', '2027-01']);
  });

  it('corrigir o dia de fechamento reposiciona as compras e respeita a fatura do banco', async () => {
    const { db, card, buy, month } = await setup(1);
    const moved = await buy('2026-11-28');
    const fixed = await buy('2026-11-10');
    await db.update(s.entries).set({ invoiceMonth: '2027-03' }).where(eq(s.entries.id, fixed));
    expect(await month(moved)).not.toBe('2027-01');
    await updateCardDays(db, card, 25, 4);
    expect(await month(moved)).toBe('2027-01');
    expect(await month(fixed)).toBe('2027-03');
  });
});
describe('parcelas importadas do banco', () => {
  const run = async (dates: string[]) => {
    const db = await openDb(`file:${join(tmpdir(), `finanzas-${randomUUID()}.db`)}`);
    const card = (await db.insert(s.accounts).values({ name: 'Cartão', kind: 'card', closingDay: 25, dueDay: 4 }).returning())[0]!.id;
    for (const [i, date] of dates.entries()) {
      await createEntryFromBank(db, {
        id: 0, pluggyId: `p${i}`, providerId: null, accountId: card, date, amountCents: -10000, description: 'Loja',
        status: 'POSTED', installmentNumber: i + 1, installmentTotal: 3, isPayment: false, entryId: null,
      });
    }
    const months = async () => {
      await groupImportedInstallments(db, [card]);
      return (await db.select().from(s.entries).orderBy(s.entries.installmentNumber)).map((e) => e.invoiceMonth);
    };
    return [await months(), await months()];
  };
  const expected = ['2026-12', '2027-01', '2027-02'];

  it('todas datadas na compra vão para faturas seguidas, sem mudar na próxima vez', async () => {
    expect(await run(['2026-11-10', '2026-11-10', '2026-11-10'])).toEqual([expected, expected]);
  });

  it('uma por mês continua igual', async () => {
    expect(await run(['2026-11-10', '2026-12-10', '2027-01-10'])).toEqual([expected, expected]);
  });
});
describe('pagamento a mais vira crédito', () => {
  const setup = async (connected = false) => {
    const db = await openDb(`file:${join(tmpdir(), `finanzas-${randomUUID()}.db`)}`);
    const account = (await db.insert(s.accounts).values({ name: 'Conta', kind: 'account' }).returning())[0]!.id;
    const card = (await db.insert(s.accounts).values({ name: 'Cartão', kind: 'card', closingDay: 25, dueDay: 4, pluggyAccountId: connected ? 'x' : null }).returning())[0]!.id;
    const buy = (date: string, amountCents: number) =>
      createEntry(db, { type: 'expense', description: `Compra ${date}`, amountCents, date, accountId: card });
    const reported = (date: string, amountCents: number) =>
      db.insert(s.bankTransactions).values({ pluggyId: randomUUID(), accountId: card, date, amountCents, description: 'Pagamento recebido', status: 'POSTED', isPayment: true });
    const inform = (date: string, amountCents: number, invoiceMonth?: string) =>
      createEntry(db, { type: 'transfer', description: 'Pagamento', amountCents, date, accountId: account, toAccountId: card, paid: true, invoiceMonth });
    const bill = async (month: string) => invoice(await loadAll(db), card, month);
    return { db, card, buy, reported, inform, bill };
  };

  it('desconta só da fatura seguinte e não muda a despesa', async () => {
    const { db, buy, reported, bill } = await setup();
    await buy('2026-11-10', 30000);
    await buy('2026-12-10', 50000);
    const before = monthTotals(await loadAll(db), '2026-12');
    await reported('2026-12-04', 32000);
    expect(await bill('2027-01')).toMatchObject({ credit: 2000, total: 48000, open: 48000 });
    expect((await bill('2027-02')).credit).toBe(0);
    expect(monthTotals(await loadAll(db), '2026-12')).toEqual(before);
  });

  it.each([30000, 20000])('sem excesso não há crédito (%s)', async (cents) => {
    const { buy, reported, bill } = await setup();
    await buy('2026-11-10', 30000);
    await reported('2026-12-04', cents);
    expect((await bill('2027-01')).credit).toBe(0);
  });

  it('a primeira fatura importada não gera crédito', async () => {
    const { buy, reported, bill } = await setup(true);
    await buy('2026-11-10', 100);
    await reported('2026-12-04', 30000);
    expect((await bill('2027-01')).credit).toBe(0);
  });

  it('crédito que o banco já lançou é descontado uma vez', async () => {
    const { db, card, buy, reported, bill } = await setup();
    await buy('2026-11-10', 30000);
    await buy('2026-12-10', 50000);
    await reported('2026-12-04', 32000);
    await db.insert(s.entries).values({ type: 'income', description: 'Crédito', amountCents: 2000, date: '2026-12-05', accountId: card, source: 'bank', paid: true, invoiceMonth: '2027-01' });
    expect(await bill('2027-01')).toMatchObject({ credit: 0, total: 48000 });
  });

  it('antecipado informado na fatura aberta e também no cartão conta uma vez', async () => {
    const { buy, reported, inform, bill } = await setup();
    await buy('2026-11-10', 30000);
    await buy('2026-12-10', 50000);
    await inform('2026-12-04', 30000);
    await inform('2026-12-20', 10000, '2027-01');
    await reported('2026-12-04', 30000);
    await reported('2026-12-20', 10000);
    expect((await bill('2026-12')).paid).toBe(30000);
    expect(await bill('2027-01')).toMatchObject({ credit: 0, paid: 10000, open: 40000 });
  });

  it('antecipado que só o cartão informou abate a fatura aberta', async () => {
    const { buy, reported, bill } = await setup();
    await buy('2026-11-10', 30000);
    await buy('2026-12-10', 50000);
    await reported('2026-12-04', 30000);
    await reported('2026-12-20', 10000);
    expect((await bill('2027-01')).open).toBe(40000);
  });
});
describe('total oficial da fatura', () => {
  const setup = async () => {
    const db = await openDb(`file:${join(tmpdir(), `finanzas-${randomUUID()}.db`)}`);
    const account = (await db.insert(s.accounts).values({ name: 'Conta', kind: 'account' }).returning())[0]!.id;
    const card = (await db.insert(s.accounts).values({ name: 'Cartão', kind: 'card', closingDay: 25, dueDay: 4, pluggyAccountId: 'x' }).returning())[0]!.id;
    const buy = (date: string, amountCents: number) =>
      createEntry(db, { type: 'expense', description: `Compra ${date}`, amountCents, date, accountId: card });
    await buy('2026-11-10', 30000);
    await buy('2026-12-10', 50000);
    await createEntry(db, { type: 'transfer', description: 'Pagamento', amountCents: 33000, date: '2026-11-27', accountId: account, toAccountId: card, paid: true, invoiceMonth: '2026-12' });
    return { db, card };
  };

  it('vale o total do banco, inclusive no crédito, mesmo sendo a primeira fatura importada', async () => {
    const { db, card } = await setup();
    await db.insert(s.bills).values({ pluggyId: 'b1', month: '2026-12', checkedAt: '2026-12-22', accountId: card, totalCents: 31000 });
    const ledger = await loadAll(db);
    expect(invoice(ledger, card, '2026-12')).toMatchObject({ total: 31000, unlisted: 1000, open: 0 });
    expect(invoice(ledger, card, '2027-01')).toMatchObject({ credit: 2000, total: 48000 });
  });

  it('reconhece o pagamento antecipado', () => {
    expect(isCardPayment('PAGTO ANTECIPADO PIX')).toBe(true);
    expect(isCardPayment('PAGTO CAFE CENTRAL')).toBe(false);
  });
});

describe('marcado como pago, mas fora do banco', () => {
  const today = '2026-12-22';
  const setup = async () => {
    const db = await openDb(`file:${join(tmpdir(), `finanzas-${randomUUID()}.db`)}`);
    const account = (await db.insert(s.accounts).values({ name: 'Conta', kind: 'account', pluggyAccountId: 'a', bankBalanceCents: 100 }).returning())[0]!.id;
    const card = (await db.insert(s.accounts).values({ name: 'Cartão', kind: 'card', closingDay: 25, dueDay: 4, pluggyAccountId: 'c' }).returning())[0]!.id;
    await createSalary(db, { amountCents: 500000, date: today, accountId: account });
    const credit = (amountCents: number, date: string) =>
      db.insert(s.bankTransactions).values({ pluggyId: randomUUID(), accountId: account, date, amountCents, description: 'Crédito', status: 'POSTED' });
    const current = async () => (await loadPlan(db, await loadAll(db), today)).cycles[0]!;
    return { db, account, card, credit, current };
  };

  it('o salário entra na conta até o banco mostrar um valor parecido', async () => {
    const { db, credit, current } = await setup();
    const first = (await db.select().from(s.entries).where(eq(s.entries.date, today)))[0]!;
    await updateEntry(db, first.id, { paid: true });
    await credit(150000, '2026-12-17');
    expect((await current()).leftoverCents).toBe(500100);
    await credit(470000, today);
    expect((await current()).leftoverCents).toBe(100);
  });

  it('despesa e pagamento de fatura continuam descontados', async () => {
    const { db, account, card, current } = await setup();
    await createEntry(db, { type: 'expense', description: 'Financiamento', amountCents: 1000, date: today, accountId: account, paid: true });
    await createEntry(db, { type: 'transfer', description: 'Pagamento', amountCents: 2000, date: today, accountId: account, toAccountId: card, paid: true });
    expect((await current()).leftoverCents).toBe(500100 - 3000);
  });

  it('fatura e parcelas previstas formam uma linha só', async () => {
    const { db, card, current } = await setup();
    await db.insert(s.entries).values([
      { type: 'expense', description: 'Loja', amountCents: 700, date: '2026-11-18', accountId: card, source: 'bank', paid: true, invoiceMonth: '2026-12', groupId: 'g', installmentNumber: 1, installmentTotal: 2 },
      { type: 'expense', description: 'Mercado', amountCents: 300, date: '2026-12-10', accountId: card, source: 'bank', paid: true, invoiceMonth: '2027-01' },
    ]);
    const invoices = (await current()).lines.filter((l) => l.kind === 'invoice' && l.date === '2027-01-04');
    expect(invoices.map((l) => l.cents)).toEqual([-1000]);
  });
});
