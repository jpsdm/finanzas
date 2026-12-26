import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
// sempre o libsql: a transação sem chaves estrangeiras é a do computador
import { openDb, type Database } from '../src/db/node';
import * as s from '@finanzas/core/db/schema';
import { ensureSystemCategories, seedCategories } from '@finanzas/core/db/seed';
import { resetStatements, storageUsage } from '@finanzas/core/features/maintenance';
import { createEntry } from '@finanzas/core/features/entries';
import { dailyTotals, heatLevels, heatValue, loadAll } from '@finanzas/core/features/reports';
import { libsqlSync } from '@finanzas/core/sync/libsql';
import { installTracking } from '@finanzas/core/sync/tracking';

const files: string[] = [];
let db: Database;

beforeEach(async () => {
  const file = join(tmpdir(), `finanzas-${randomUUID()}.db`);
  files.push(file);
  db = await openDb(`file:${file}`);
});
afterAll(() => files.forEach((f) => { try { rmSync(f); } catch {} }));

describe('armazenamento e limpeza', () => {
  it('conta por tipo, apaga tudo sem registrar a limpeza para a sincronização e volta ao começo', async () => {
    const initial = (await db.select().from(s.categories)).length;
    const account = (await db.insert(s.accounts).values({ name: 'Conta', kind: 'account' }).returning())[0]!.id;
    const person = (await db.insert(s.people).values({ name: 'Ana' }).returning())[0]!.id;
    const sync = libsqlSync(db.$client);
    await installTracking(sync);
    await createEntry(db, {
      type: 'expense', description: 'Ingressos', amountCents: 15000, date: '2027-01-10', accountId: account,
      shares: [{ personId: person, amountCents: 5000 }],
    });

    const usage = await storageUsage(sync.query);
    expect(usage.totalBytes).toBeGreaterThan(0);
    expect(usage.groups.find((g) => g.label === 'Lançamentos')).toMatchObject({ records: 1 });
    expect(usage.groups.find((g) => g.label === 'Lançamentos')!.bytes).toBeGreaterThan(0);

    await db.$client.migrate(await resetStatements(sync.query));
    await seedCategories(db);
    await ensureSystemCategories(db);

    expect(await db.select().from(s.entries)).toEqual([]);
    expect(await db.select().from(s.accounts)).toEqual([]);
    expect(await db.select().from(s.shares)).toEqual([]);
    expect(await db.select().from(s.categories)).toHaveLength(initial);
    // nada a enviar: o outro aparelho não apaga os dados dele
    expect(await sync.query('SELECT * FROM sync_changes')).toEqual([]);
    expect(await sync.query("SELECT name FROM sqlite_master WHERE type = 'trigger'")).toEqual([]);
  });
});

describe('calendário de calor', () => {
  it('empate em valores baixos não vira intensidade máxima', () => {
    const levels = heatLevels([1, 1, 1, 1, 1, 1, 1, 2, 3, 0]);
    expect(levels).toEqual([2, 2, 2, 2, 2, 2, 2, 3, 4, 0]);
  });

  it('soma por dia só a sua parte e dá um nível a cada dia com movimento', async () => {
    const account = (await db.insert(s.accounts).values({ name: 'Conta', kind: 'account' }).returning())[0]!.id;
    const person = (await db.insert(s.people).values({ name: 'Ana' }).returning())[0]!.id;
    const add = (description: string, amountCents: number, date: string, shares?: { personId: number; amountCents: number }[]) =>
      createEntry(db, { type: 'expense', description, amountCents, date, accountId: account, shares });
    await add('Aluguel', 200000, '2027-02-05');
    await add('Jantar', 10000, '2027-02-10', [{ personId: person, amountCents: 6000 }]);
    await add('Padaria', 1000, '2027-02-10');

    const days = dailyTotals(await loadAll(db), '2027-02');
    expect(days).toHaveLength(28);
    expect(days[9]).toMatchObject({ date: '2027-02-10', expense: 5000, income: 0 });
    expect(days[9]!.items).toHaveLength(2);
    const levels = heatLevels(days.map((d) => heatValue(d, 'expense')));
    expect([levels[4], levels[9], levels[0]]).toEqual([4, 2, 0]);
    expect(heatLevels(days.map((d) => heatValue(d, 'income')))).toEqual(Array(28).fill(0));
  });
});
