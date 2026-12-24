import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createClient, type Client } from '@libsql/client';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/libsql';
import { afterAll, describe, expect, it } from 'vitest';
import { openDb } from '@finanzas/core/db/node';
import * as s from '@finanzas/core/db/schema';
import { createEntry, materializeRecurrences } from '@finanzas/core/features/entries';
import { categoryUsage, deleteCategory, findOrCreatePerson, forgetPerson, saveCategory } from '@finanzas/core/features/manage';
import { peopleList, setBudget } from '@finanzas/core/features/reports';
import { libsqlSync } from '@finanzas/core/sync/libsql';
import { applyChanges, changesSince, latestSeq, snapshot } from '@finanzas/core/sync/merge';
import { installTracking } from '@finanzas/core/sync/tracking';

const folder = mkdtempSync(join(tmpdir(), 'finanzas-removal-'));
const clients: Client[] = [];
afterAll(() => {
  clients.forEach((c) => c.close());
  try {
    rmSync(folder, { recursive: true, force: true });
  } catch {}
});

let n = 0;
async function device() {
  const path = join(folder, `d${n++}.db`);
  await openDb(`file:${path}`);
  const client = createClient({ url: `file:${path}` });
  clients.push(client);
  const sync = libsqlSync(client);
  await installTracking(sync);
  return { db: drizzle(client, { schema: s }), sync };
}
type Db = Awaited<ReturnType<typeof device>>['db'];

async function setup(db: Db) {
  const account = (await db.insert(s.accounts).values({ name: 'Conta', kind: 'account' }).returning())[0]!.id;
  await saveCategory(db, { name: 'Hobby', type: 'expense' });
  const parent = (await db.select().from(s.categories).where(eq(s.categories.name, 'Hobby')))[0]!.id;
  await saveCategory(db, { name: 'Jogos', type: 'expense', parentId: parent });
  const child = (await db.select().from(s.categories).where(eq(s.categories.name, 'Jogos')))[0]!.id;
  const base = { type: 'expense' as const, accountId: account, date: '2027-01-10' };
  await createEntry(db, { ...base, description: 'Peça', amountCents: 1000, categoryId: parent });
  await createEntry(db, { ...base, description: 'Jogo', amountCents: 2000, categoryId: child });
  await createEntry(db, { ...base, description: 'Clube', amountCents: 3000, categoryId: child, repeat: 'monthly' });
  await createEntry(db, { ...base, description: 'Outra coisa', amountCents: 4000 });
  await setBudget(db, parent, '2027-01', 10000);
  return { account, parent, child };
}
const entries = (db: Db) => db.select().from(s.entries);

describe('excluir categoria', () => {
  it('mantendo, os lançamentos ficam sem categoria como decisão sua', async () => {
    const { db } = await device();
    const { parent, child } = await setup(db);
    const before = (await entries(db)).length;
    expect((await categoryUsage(db, parent)).subcategories).toBe(1);
    await deleteCategory(db, parent, 'keep');
    const after = await entries(db);
    expect(after).toHaveLength(before);
    expect(after.filter((e) => e.description !== 'Outra coisa').every((e) => e.categoryId === null && e.categorySource === 'user')).toBe(true);
    expect((await db.select().from(s.categories)).some((c) => c.id === parent || c.id === child)).toBe(false);
    expect(await db.select().from(s.budgets)).toHaveLength(0);
  });

  it('apagando tudo, a conta fixa não volta a gerar lançamentos', async () => {
    const { db } = await device();
    const { parent } = await setup(db);
    await deleteCategory(db, parent, 'delete');
    await materializeRecurrences(db);
    expect((await entries(db)).map((e) => e.description)).toEqual(['Outra coisa']);
    expect(await db.select().from(s.recurrences)).toHaveLength(0);
  });

  it('não exclui as categorias de reembolso', async () => {
    const { db } = await device();
    const system = (await db.select().from(s.categories)).find((c) => c.system)!;
    await expect(deleteCategory(db, system.id, 'delete')).rejects.toThrow('reembolsos');
  });

  it('a exclusão chega no outro aparelho', async () => {
    const pc = await device();
    const { parent } = await setup(pc.db);
    const phone = await device();
    const copy = await snapshot(pc.sync);
    await applyChanges(phone.sync, copy.changes, { replace: true });
    const seen = await latestSeq(pc.sync.query);
    await new Promise((done) => setTimeout(done, 5));
    await deleteCategory(pc.db, parent, 'delete');
    const result = await applyChanges(phone.sync, await changesSince(pc.sync, seen));
    expect(result.conflicts).toEqual([]);
    expect((await entries(phone.db)).map((e) => e.description)).toEqual(['Outra coisa']);
    expect((await phone.db.select().from(s.categories)).some((c) => c.id === parent)).toBe(false);
  });
});

describe('esquecer pessoa', () => {
  it('sem dívidas, apaga; com dívidas, só some das sugestões', async () => {
    const { db } = await device();
    const account = (await db.insert(s.accounts).values({ name: 'Conta', kind: 'account' }).returning())[0]!.id;
    const free = await findOrCreatePerson(db, 'Caio');
    const owing = await findOrCreatePerson(db, 'Duda');
    await createEntry(db, {
      type: 'expense', description: 'Ingressos', amountCents: 10000, date: '2027-01-10', accountId: account,
      shares: [{ personId: owing, amountCents: 5000 }],
    });
    await forgetPerson(db, free);
    await forgetPerson(db, owing);
    expect((await peopleList(db)).map((p) => [p.name, p.hidden])).toEqual([['Duda', true]]);
    expect(await db.select().from(s.shares)).toHaveLength(1);
    await findOrCreatePerson(db, 'duda');
    expect((await peopleList(db))[0]!.hidden).toBe(false);
  });
});
