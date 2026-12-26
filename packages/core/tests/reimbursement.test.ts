import { createEntryFromBank, markAsTransfer, setDestination, unmarkTransfer } from '@finanzas/core/features/reconciliation';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createClient } from '@libsql/client';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Classifier } from '@finanzas/core/ai/client';
import { openDb, type Database } from '@finanzas/core/db/node';
import * as s from '@finanzas/core/db/schema';
import { categorize } from '@finanzas/core/features/categorize';
import { findOrCreateCategory } from '@finanzas/core/features/categories';
import { changedFields, createEntry, deleteEntries, deleteEntry, materializeRecurrences, updateEntry } from '@finanzas/core/features/entries';
import { syncConnection } from '@finanzas/core/features/sync';
import { attempts, nextSyncAt, runDueSyncs } from '@finanzas/core/features/auto-sync';
import { mockClient } from '@finanzas/core/pluggy/mock';
import { budgetStatus, copyBudgets, loadAll, monthTotals, setBudget } from '@finanzas/core/features/reports';
import { suggestPlan } from '@finanzas/core/features/advisor';
import { assignSuggestions, chargeOnly, forgive, listShares, rankReimbursement, settle, undoSettlements } from '@finanzas/core/features/sharing';
import { suggestCategory } from '@finanzas/core/features/suggest';

const files: string[] = [];
let db: Database;
let account: number;
let people: number[];

beforeEach(async () => {
  const file = join(tmpdir(), `finanzas-${randomUUID()}.db`);
  files.push(file);
  db = await openDb(`file:${file}`);
  account = (await db.insert(s.accounts).values({ name: 'Conta', kind: 'account' }).returning())[0]!.id;
  people = (await db.insert(s.people).values([{ name: 'Ana' }, { name: 'Bia' }]).returning()).map((p) => p.id);
});
afterAll(() => files.forEach((f) => { try { rmSync(f); } catch {} }));

const category = async (name: string) => (await db.select().from(s.categories)).find((c) => c.name === name)!;
const entry = async (id: number) => (await db.select().from(s.entries).where(eq(s.entries.id, id)))[0]!;
const income = async (amountCents: number, description = 'PIX Ana') =>
  (await db.insert(s.entries).values({ type: 'income', description, amountCents, date: '2027-01-12', accountId: account, paid: true, source: 'bank' }).returning())[0]!.id;
const split = () =>
  createEntry(db, {
    type: 'expense', description: 'Ingressos', amountCents: 15000, date: '2027-01-10', accountId: account,
    shares: people.map((personId) => ({ personId, amountCents: 5000 })),
  });

describe('reembolso', () => {
  it('recebimento parcial: o resto vira despesa minha e desfazer volta a cobrar', async () => {
    await split();
    const before = monthTotals(await loadAll(db), '2027-01');
    const [first] = await listShares(db);
    const pix = await income(2000);
    await settle(db, { shareIds: [first!.id], incomeEntryId: pix, date: '2027-01-12', forgiveRest: true });
    expect((await listShares(db))[0]).toMatchObject({ paidCents: 2000, forgivenCents: 3000, openCents: 0 });
    expect(monthTotals(await loadAll(db), '2027-01')).toEqual({ ...before, expense: before.expense + 3000 });

    await undoSettlements(db, first!.id);
    expect((await listShares(db))[0]).toMatchObject({ paidCents: 0, forgivenCents: 0, openCents: 5000 });
    expect(monthTotals(await loadAll(db), '2027-01').expense).toBe(before.expense);
  });

  it('cobrar só parte perdoa o resto antes de receber', async () => {
    await split();
    const [first] = await listShares(db);
    await expect(chargeOnly(db, first!.id, 5000)).rejects.toThrow('menor');
    await chargeOnly(db, first!.id, 2500);
    expect((await listShares(db))[0]).toMatchObject({ forgivenCents: 2500, openCents: 2500 });
    await settle(db, { shareIds: [first!.id], amountCents: 1000, date: '2027-01-12' });
    expect((await listShares(db))[0]).toMatchObject({ paidCents: 1000, openCents: 1500 });
  });

  it('o recebimento vira "Reembolso", não ensina nada e o desfazer limpa', async () => {
    await split();
    const before = monthTotals(await loadAll(db), '2027-01');
    const pix = await income(10000);
    const [first, second] = await listShares(db);
    await settle(db, { shareIds: [first!.id], incomeEntryId: pix, date: '2027-01-12' });
    await settle(db, { shareIds: [second!.id], incomeEntryId: pix, date: '2027-01-12' });
    const reimbursement = (await category('Reembolso')).id;
    expect(await entry(pix)).toMatchObject({ categoryId: reimbursement, categorySource: 'system' });
    expect(monthTotals(await loadAll(db), '2027-01')).toEqual(before);

    const other = await income(700, 'PIX Ana');
    await categorize(db, [account], null);
    expect((await entry(other)).categoryId).toBeNull();
    expect((await entry(pix)).categoryId).toBe(reimbursement);

    await undoSettlements(db, first!.id);
    expect((await entry(pix)).categoryId).toBe(reimbursement);
    await undoSettlements(db, second!.id);
    expect((await entry(pix)).categoryId).toBeNull();
  });

  it('pagamento parcial deixa o restante a receber', async () => {
    await split();
    const [first] = await listShares(db);
    await settle(db, { shareIds: [first!.id], incomeEntryId: await income(2000), date: '2027-01-12' });
    expect((await listShares(db))[0]!.openCents).toBe(3000);
  });

  it('perdoado entra na sua parte e sobrevive à edição da divisão', async () => {
    const [id] = await split();
    for (const share of await listShares(db)) await forgive(db, share.id);
    expect(monthTotals(await loadAll(db), '2027-01').expense).toBe(15000);
    await updateEntry(db, id!, { shares: people.map((personId) => ({ personId, amountCents: 4000 })) });
    expect((await listShares(db)).map((x) => x.forgivenCents)).toEqual([4000, 4000]);
    expect(monthTotals(await loadAll(db), '2027-01').expense).toBe(15000);
  });
});

describe('sugestão ao lançar', () => {
  const counting = (answer: number | null) => {
    let calls = 0;
    const classify: Classifier = async (items) => {
      calls++;
      return items.map(() => answer);
    };
    return { classify, calls: () => calls };
  };

  it('"UBER" acha Transporte pelo histórico, sem IA', async () => {
    const transport = (await category('Transporte')).id;
    await createEntry(db, { type: 'expense', description: 'UBER TRIP SAO PAULO', amountCents: 100, date: '2027-01-10', accountId: account, categoryId: transport });
    const ai = counting(null);
    expect(await suggestCategory(db, 'Uber', 'expense', ai.classify)).toEqual({ categoryId: transport, source: 'history' });
    expect(ai.calls()).toBe(0);
  });

  it('nome novo pergunta uma vez só; PIX nunca', async () => {
    const leisure = (await category('Lazer')).id;
    const ai = counting(leisure);
    for (let i = 0; i < 2; i++) expect(await suggestCategory(db, 'Cinema Lua', 'expense', ai.classify)).toEqual({ categoryId: leisure, source: 'ai' });
    expect(await suggestCategory(db, 'PIX Fulano Tal', 'expense', ai.classify)).toBeNull();
    expect(ai.calls()).toBe(1);
  });
});

describe('migration', () => {
  it.each([false, true])('cria as categorias de reembolso (já existia: %s)', async (existing) => {
    const dir = mkdtempSync(join(tmpdir(), 'mig-'));
    cpSync('packages/core/drizzle', dir, { recursive: true });
    const journal = join(dir, 'meta', '_journal.json');
    const data = JSON.parse(readFileSync(journal, 'utf8'));
    data.entries = data.entries.slice(0, 4);
    writeFileSync(journal, JSON.stringify(data));
    const url = `file:${join(dir, 'old.db').replaceAll('\\', '/')}`;
    const client = createClient({ url });
    await migrate(drizzle(client), { migrationsFolder: dir });
    await client.execute(`insert into categories (name, type) values ('${existing ? 'reembolso' : 'Outra'}', 'income')`);
    client.close();
    await openDb(url);
    const upgraded = await openDb(url);
    const rows = await upgraded.select().from(s.categories);
    expect(rows.filter((r) => r.system).map((r) => r.system).sort()).toEqual(['reimbursable', 'reimbursement']);
    expect(rows.filter((r) => r.name.toLowerCase() === 'reembolso')).toHaveLength(1);
  });
});

describe('pagamentos sobrevivem a mudanças na compra', () => {
  const paidByAna = async () => {
    const [id] = await split();
    const pix = await income(5000);
    const [ana] = await listShares(db);
    await settle(db, { shareIds: [ana!.id], incomeEntryId: pix, date: '2027-01-12' });
    return { id: id!, pix };
  };

  it('editar a divisão mantém o que já foi pago', async () => {
    const { id } = await paidByAna();
    const carla = (await db.insert(s.people).values({ name: 'Carla' }).returning())[0]!.id;
    await updateEntry(db, id, { shares: [...people, carla].map((personId) => ({ personId, amountCents: 5000 })) });
    expect((await listShares(db)).map((x) => [x.paidCents, x.openCents])).toEqual([[5000, 0], [0, 5000], [0, 5000]]);
    await expect(updateEntry(db, id, { shares: [{ personId: people[1]!, amountCents: 5000 }] })).rejects.toThrow('já pagou');
    expect(await listShares(db)).toHaveLength(3);
  });

  it('excluir a compra solta o recebimento', async () => {
    const { id, pix } = await paidByAna();
    await deleteEntry(db, id);
    expect(await entry(pix)).toMatchObject({ categoryId: null, categorySource: null });
  });
});

describe('sugestão de recebimento', () => {
  it('compara palavras inteiras e usa cada entrada uma vez', () => {
    const share = { openCents: 5000, person: { name: 'Ana' }, entry: { date: '2027-01-10' } };
    const other = { availableCents: 100, description: 'PIX Mariana', date: '2027-01-12' };
    expect(rankReimbursement(share, other)).toBe(5);
    const found = assignSuggestions([
      { key: 'bia', incomeId: 1, score: 55 },
      { key: 'ana', incomeId: 1, score: 95 },
    ]);
    expect([...found]).toEqual([['ana', 1]]);
  });
});

describe('categoria pelos registros', () => {
  const add = (description: string, categoryId: number, date = '2027-01-10') =>
    createEntry(db, { type: 'expense', description, amountCents: 100, date, accountId: account, categoryId });
  const never: Classifier = async () => {
    throw new Error('não era para chamar a IA');
  };

  it('"uber" e "ube" acham Transporte mesmo havendo Uber Eats', async () => {
    const transport = (await category('Transporte')).id;
    const food = (await category('Alimentação')).id;
    for (const n of [1111, 2222, 3333]) await add(`COMPRA CARTAO VISA - UBER *TRIP HELP.UBER - DOCTO: ${n}`, transport);
    await add('COMPRA CARTAO VISA - UBER *EATS - DOCTO: 4444', food);
    for (const typed of ['uber', 'ube', 'Uber']) {
      expect(await suggestCategory(db, typed, 'expense', never)).toEqual({ categoryId: transport, source: 'history' });
    }
    expect((await suggestCategory(db, 'uber eats', 'expense', never))?.categoryId).toBe(food);
  });

  it('o invólucro do banco não torna duas lojas parecidas', async () => {
    await add('COMPRA CARTAO VISA - MERCADO SOL - DOCTO: 1111', (await category('Mercado')).id);
    expect(await suggestCategory(db, 'COMPRA CARTAO VISA - MERCADO LUA - DOCTO: 2222', 'expense', null)).toBeNull();
  });

  it('nem na sincronização', async () => {
    await add('COMPRA CARTAO VISA - MERCADO SOL - DOCTO: 1111', (await category('Mercado')).id);
    const [other] = await createEntry(db, {
      type: 'expense', description: 'COMPRA CARTAO VISA - MERCADO LUA - DOCTO: 2222', amountCents: 100, date: '2027-01-11', accountId: account,
    });
    await categorize(db, [account], null);
    expect((await entry(other!)).categoryId).toBeNull();
  });
});

describe('parcelas divididas', () => {
  it.each([3333, 5000])('cada pessoa paga exatamente a sua parte em 3x (%i cada)', async (each) => {
    await createEntry(db, {
      type: 'expense', description: 'Passagem', amountCents: 10000, date: '2027-01-10', accountId: account,
      installments: 3, shares: people.map((personId) => ({ personId, amountCents: each })),
    });
    const shares = await listShares(db);
    for (const personId of people) {
      expect(shares.filter((x) => x.personId === personId).reduce((sum, x) => sum + x.amountCents, 0)).toBe(each);
    }
    for (const id of new Set(shares.map((x) => x.entryId))) {
      const owed = shares.filter((x) => x.entryId === id).reduce((sum, x) => sum + x.amountCents, 0);
      expect(owed).toBeLessThanOrEqual((await entry(id)).amountCents);
    }
  });

  it('dividir depois, escolhendo "Todas", alcança a parcela já paga', async () => {
    const [first] = await createEntry(db, {
      type: 'expense', description: 'Curso', amountCents: 30000, date: '2027-01-10', accountId: account, installments: 3, paid: true,
    });
    const last = (await db.select().from(s.entries)).at(-1)!.id;
    await updateEntry(db, last, { shares: [{ personId: people[0]!, amountCents: 5000 }] }, 'all');
    expect((await listShares(db)).map((x) => x.entryId)).toContain(first);
    expect(await listShares(db)).toHaveLength(3);
  });
});

describe('excluir selecionados', () => {
  it('não volta da conta fixa, e solta o PIX', async () => {
    const [purchase] = await split();
    const pix = await income(5000);
    await settle(db, { shareIds: [(await listShares(db))[0]!.id], incomeEntryId: pix, date: '2027-01-12' });
    const [monthly] = await createEntry(db, { type: 'expense', description: 'Plano', amountCents: 900, date: '2027-01-05', accountId: account, repeat: 'monthly' });
    await materializeRecurrences(db);
    const before = (await db.select().from(s.entries)).length;
    await deleteEntries(db, [purchase!, monthly!]);
    await materializeRecurrences(db);
    expect((await db.select().from(s.entries)).length).toBe(before - 2);
    expect(await entry(pix)).toMatchObject({ categoryId: null, categorySource: null });
  });

  it('o importado excluído não é recriado na sincronização', async () => {
    const connection = (await db.insert(s.connections).values({ itemId: 'item-teste', name: 'Teste' }).returning())[0]!.id;
    await syncConnection(db, mockClient(), connection, '2027-01-15', null);
    const imported = (await db.select().from(s.entries)).map((e) => e.id);
    expect(imported.length).toBeGreaterThan(0);
    await deleteEntries(db, imported);
    await syncConnection(db, mockClient(), connection, '2027-01-15', null);
    expect(await db.select().from(s.entries)).toHaveLength(0);
  });
});

describe('salvar "Todas" pela tela', () => {
  /** o que o formulário envia quando nada foi alterado */
  const form = async (id: number) => {
    const e = await entry(id);
    const shares = (await db.select().from(s.shares).where(eq(s.shares.entryId, id))).map((x) => ({ personId: x.personId, amountCents: x.amountCents }));
    return { ...e, paid: false, tagIds: [], shares };
  };

  it('espalha a divisão que já existe numa parcela do cartão', async () => {
    const card = (await db.insert(s.accounts).values({ name: 'Cartão', kind: 'card', closingDay: 1, dueDay: 10 }).returning())[0]!.id;
    const [first] = await createEntry(db, { type: 'expense', description: 'Curso', amountCents: 30000, date: '2027-01-10', accountId: card, installments: 3 });
    await updateEntry(db, first!, { shares: [{ personId: people[0]!, amountCents: 5000 }] });
    expect(await changedFields(db, first!, await form(first!), 'one')).toEqual({});
    await updateEntry(db, first!, await changedFields(db, first!, await form(first!), 'all'), 'all');
    expect((await listShares(db)).map((x) => x.amountCents)).toEqual([5000, 5000, 5000]);
  });

  it('conta fixa: meses já pagos ficam como estão', async () => {
    const [paid, next] = await createEntry(db, { type: 'expense', description: 'Aluguel', amountCents: 9000, date: '2027-01-05', accountId: account, repeat: 'monthly', paid: true });
    await updateEntry(db, next!, { shares: [{ personId: people[0]!, amountCents: 3000 }] }, 'all');
    const split = (await listShares(db)).map((x) => x.entryId);
    expect(split).toContain(next);
    expect(split).not.toContain(paid);
  });
});

describe('categoria criada na busca', () => {
  it('cria uma vez, reaproveita a existente e desarquiva', async () => {
    const id = await findOrCreateCategory(db, ' Jardinagem ', 'expense');
    await db.update(s.categories).set({ archived: true }).where(eq(s.categories.id, id));
    expect(await findOrCreateCategory(db, 'jardinagem', 'expense')).toBe(id);
    expect((await category('Jardinagem')).archived).toBe(false);
    expect(await findOrCreateCategory(db, 'Jardinagem', 'income')).not.toBe(id);
    await expect(findOrCreateCategory(db, '  ', 'expense')).rejects.toThrow('nome');
  });
});
describe('limites por mês e sugestão', () => {
  const limitOf = async (month: string, id: number, carry = false) =>
    (await budgetStatus(db, await loadAll(db), month, { carry })).find((x) => x.category.id === id)!.limitCents;

  it('vale só no mês; copiar não sobrescreve; o planejamento assume o último', async () => {
    const [food, home] = [(await category('Alimentação')).id, (await category('Casa')).id];
    await setBudget(db, food, '2026-03', 50000);
    await setBudget(db, home, '2026-03', 90000);
    expect(await limitOf('2026-04', food)).toBe(0);
    expect(await limitOf('2026-04', food, true)).toBe(50000);
    await setBudget(db, food, '2026-04', 30000);
    expect(await copyBudgets(db, '2026-04')).toBe(1);
    expect([await limitOf('2026-04', food), await limitOf('2026-04', home)]).toEqual([30000, 90000]);
    await setBudget(db, food, '2026-04', 0);
    expect(await limitOf('2026-04', food)).toBe(0);
  });

  it('monta a sugestão com os totais, sem mandar descrições', async () => {
    const food = (await category('Alimentação')).id;
    await createEntry(db, { type: 'expense', description: 'Segredo Ficticio', amountCents: 100000, date: '2026-03-10', accountId: account, categoryId: food });
    let sent = '';
    const plan = await suggestPlan(
      db,
      await loadAll(db),
      { month: '2026-04', today: '2026-04-05', goal: { basis: 'spending', unit: 'percent', amount: 20 }, incomeCents: 0, note: 'viagem' },
      async (_, user) => {
        sent = user;
        // a IA responde com o número curto que recebeu, não com o id do banco
        const short = (JSON.parse(user) as { categorias: { id: number; nome: string }[] }).categorias.find((c) => c.nome === 'Alimentação')!.id;
        expect(short).toBeLessThan(1000);
        return `{"resumo":"Corte em alimentação","limites":[{"id":${short},"limite":700,"motivo":"cresceu"}],"dicas":["cozinhar"]}`;
      },
    );
    expect(sent).not.toContain('Segredo');
    expect(plan.categories.find((c) => c.id === food)).toMatchObject({ limitCents: 80000, reason: 'cresceu' });
    expect(plan).toMatchObject({ baseCents: 100000, savingCents: 20000, feasible: true });
  });
});
describe('sincronização automática', () => {
  const hour = 3_600_000;

  it('roda 24h depois da última e, se falhar, tenta de novo em 1h', async () => {
    const [connection] = await db.insert(s.connections).values({ itemId: 'auto', name: 'Banco' }).returning();
    attempts.clear();
    const start = Date.now();
    expect(await runDueSyncs(db, mockClient(), start, null)).toBe(1);
    const [synced] = await db.select().from(s.connections);
    expect(nextSyncAt(synced!)).toBe(Date.parse(synced!.lastSyncAt!) + 24 * hour);
    expect(await runDueSyncs(db, mockClient(), start + 23 * hour, null)).toBe(0);
    expect(await runDueSyncs(db, mockClient(), start + 25 * hour, null)).toBe(1);

    const broken = { ...mockClient(), item: async () => { throw new Error('fora do ar'); } };
    await db.update(s.connections).set({ lastSyncAt: null }).where(eq(s.connections.id, connection!.id));
    expect(await runDueSyncs(db, broken, start, null)).toBe(0);
    expect(nextSyncAt({ lastSyncAt: null }, attempts.get(connection!.id))).toBe(start + hour);
    expect(await runDueSyncs(db, mockClient(), start + hour / 2, null)).toBe(0);
    expect(await runDueSyncs(db, mockClient(), start + hour, null)).toBe(1);
  });
});
describe('consultas de fatura', () => {
  it('fatura aberta não é consultada todo dia, e uma falha não apaga o mês', async () => {
    const [connection] = await db.insert(s.connections).values({ itemId: 'bills', name: 'Banco' }).returning();
    let calls = 0;
    let broken = false;
    const base = mockClient();
    const client = {
      ...base,
      transactions: async (id: string, from: string) =>
        (await base.transactions(id, from)).map((x) => ({ ...x, creditCardMetadata: { ...x.creditCardMetadata, billId: 'b1' } })),
      bills: async () => {
        calls++;
        if (broken) throw new Error('limite');
        return [{ id: 'b1', dueDate: '2030-05-04', totalAmount: 10 }];
      },
    };
    await syncConnection(db, client, connection!.id, '2030-04-01', null);
    await syncConnection(db, client, connection!.id, '2030-04-02', null);
    expect(calls).toBe(1);
    broken = true;
    await syncConnection(db, client, connection!.id, '2030-05-10', null);
    expect(calls).toBe(2);
    expect((await db.select().from(s.bills))[0]!.month).toBe('2030-05');
  });
});
describe('excluir marcados com escopo', () => {
  it('leva junto as próximas parcelas ou a compra toda, só quando pedido', async () => {
    const buy = () => createEntry(db, { type: 'expense', description: 'Curso', amountCents: 40000, date: '2026-03-10', accountId: account, installments: 4 });
    const left = async (ids: number[]) => (await db.select().from(s.entries)).filter((e) => ids.includes(e.id)).map((e) => e.installmentNumber).sort();
    const a = await buy();
    await deleteEntries(db, [a[1]!]);
    expect(await left(a)).toEqual([1, 3, 4]);
    const b = await buy();
    await deleteEntries(db, [b[2]!], 'following');
    expect(await left(b)).toEqual([1, 2]);
    const c = await buy();
    await deleteEntries(db, [c[1]!, c[2]!], 'all');
    expect(await left(c)).toEqual([]);
  });
});
describe('pendente confirmada com outro id', () => {
  it('continua o mesmo lançamento, com a categoria que você deu', async () => {
    const [connection] = await db.insert(s.connections).values({ itemId: 'pend', name: 'Banco' }).returning();
    let posted = false;
    const base = mockClient();
    const client = {
      ...base,
      transactions: async (id: string, from: string) =>
        (await base.transactions(id, from)).slice(0, 1).map((x) =>
          posted
            ? { ...x, id: `${x.id}-ok`, providerId: undefined, status: 'POSTED' as const, date: new Date(Date.parse(x.date) + 86_400_000).toISOString() }
            : { ...x, providerId: undefined, status: 'PENDING' as const },
        ),
    };
    await syncConnection(db, client, connection!.id, '2030-04-01', null);
    const before = await db.select().from(s.entries);
    const food = (await category('Alimentação')).id;
    for (const e of before) await updateEntry(db, e.id, { categoryId: food });
    posted = true;
    await syncConnection(db, client, connection!.id, '2030-04-02', null);
    const after = await db.select().from(s.entries);
    expect(after.map((e) => e.id)).toEqual(before.map((e) => e.id));
    expect(after.every((e) => e.categoryId === food)).toBe(true);
  });
});
describe('excluir todas no cartão', () => {
  it('leva as parcelas pagas, lançadas à mão ou importadas', async () => {
    const [card] = await db.insert(s.accounts).values({ name: 'Cartão do teste', kind: 'card', closingDay: 25, dueDay: 4 }).returning();
    const manual = await createEntry(db, { type: 'expense', description: 'Móvel', amountCents: 30000, date: '2026-03-10', accountId: card!.id, installments: 3 });
    const left = async (ids: number[]) => (await db.select().from(s.entries)).filter((e) => ids.includes(e.id)).length;
    await deleteEntries(db, [manual[0]!], 'all');
    expect(await left(manual)).toBe(0);
    const imported = await createEntry(db, { type: 'expense', description: 'Loja', amountCents: 30000, date: '2026-03-10', accountId: card!.id, installments: 3 });
    for (const id of imported) await updateEntry(db, id, { paid: true });
    await db.update(s.entries).set({ source: 'bank' }).where(eq(s.entries.groupId, (await db.select().from(s.entries).where(eq(s.entries.id, imported[0]!)))[0]!.groupId!));
    await deleteEntries(db, [imported[1]!], 'all');
    expect(await left(imported)).toBe(0);
  });
});
describe('editar transferência', () => {
  it('troca o cartão pago e volta a ser despesa', async () => {
    const add = async (name: string) =>
      (await db.insert(s.accounts).values({ name, kind: 'card', closingDay: 25, dueDay: 4 }).returning())[0]!.id;
    const [one, two] = [await add('Cartão um'), await add('Cartão dois')];
    const [id] = await createEntry(db, { type: 'transfer', description: 'Pagamento de fatura', amountCents: 5000, date: '2026-12-10', accountId: account, toAccountId: one, paid: true });
    const get = async () => (await db.select().from(s.entries).where(eq(s.entries.id, id!)))[0]!;
    await setDestination(db, id!, two);
    expect((await get()).toAccountId).toBe(two);
    await setDestination(db, id!, one, 'one', '2026-10');
    expect((await get()).invoiceMonth).toBe('2026-10');
    await expect(setDestination(db, id!, account)).rejects.toThrow('diferentes');
    await unmarkTransfer(db, id!);
    expect(await get()).toMatchObject({ type: 'expense', toAccountId: null, invoiceMonth: null, categorySource: 'user' });
  });
});
describe('transferência vinda do banco', () => {
  const setup = async () => {
    const [connection] = await db.insert(s.connections).values({ itemId: `t-${Math.random()}`, name: 'Banco' }).returning();
    const account = async (name: string, kind: 'account' | 'card') =>
      (await db.insert(s.accounts).values({ name, kind, closingDay: 25, dueDay: 4 }).returning())[0]!.id;
    const checking = await account('Corrente', 'account');
    const card = await account('Cartão', 'card');
    const bank = async (accountId: number, cents: number, isPayment = false, withEntry = true) => {
      const [row] = await db
        .insert(s.bankTransactions)
        .values({ pluggyId: `p-${Math.random()}`, accountId, date: '2026-12-04', amountCents: cents, description: 'Fatura', status: 'POSTED', isPayment })
        .returning();
      if (!withEntry) return { id: row!.id, entryId: 0 };
      const entryId = await createEntryFromBank(db, row!);
      await db.update(s.bankTransactions).set({ entryId }).where(eq(s.bankTransactions.id, row!.id));
      return { id: row!.id, entryId };
    };
    const sync = () => syncConnection(db, { ...mockClient(), accounts: async () => [] }, connection!.id, '2026-12-20', null);
    const get = async (id: number) => (await db.select().from(s.entries).where(eq(s.entries.id, id)))[0]!;
    return { checking, card, account, bank, sync, get };
  };

  it('desmarcada, continua despesa nas próximas sincronizações', async () => {
    const x = await setup();
    const out = await x.bank(x.checking, -7000);
    await x.bank(x.card, 7000, true, false);
    await x.sync();
    expect((await x.get(out.entryId)).type).toBe('transfer');
    await unmarkTransfer(db, out.entryId);
    await x.sync();
    expect((await x.get(out.entryId)).type).toBe('expense');
    await updateEntry(db, out.entryId, { categoryId: (await category('Alimentação')).id });
    await x.sync();
    expect((await x.get(out.entryId)).type).toBe('expense');
  });

  it('pagamento informado à mão ainda concilia com a saída que você categorizou, e pode ser desmarcado', async () => {
    const x = await setup();
    const out = await x.bank(x.checking, -8000);
    await updateEntry(db, out.entryId, { categoryId: (await category('Alimentação')).id });
    const [manual] = await createEntry(db, { type: 'transfer', description: 'Pagamento de fatura', amountCents: 8000, date: '2026-12-04', accountId: x.checking, toAccountId: x.card, paid: true });
    await x.bank(x.card, 8000, true, false);
    await x.sync();
    expect(await x.get(out.entryId)).toBeUndefined();
    await unmarkTransfer(db, manual!);
    await x.sync();
    const left = await db.select().from(s.entries).where(eq(s.entries.accountId, x.checking));
    expect(left.map((e) => [e.id, e.type])).toEqual([[manual, 'expense']]);
  });

  it('trocar o destino devolve a entrada na conta antiga e esconde a da nova', async () => {
    const x = await setup();
    const [one, two] = [await x.account('Poupança', 'account'), await x.account('Reserva', 'account')];
    const out = await x.bank(x.checking, -9000);
    await x.bank(one, 9000);
    await x.bank(two, 9000);
    await markAsTransfer(db, out.entryId, one);
    await setDestination(db, out.entryId, two);
    const count = async (id: number) => (await db.select().from(s.entries).where(eq(s.entries.accountId, id))).length;
    expect([await count(one), await count(two)]).toEqual([1, 0]);
  });
});