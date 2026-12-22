import { eq, isNotNull } from 'drizzle-orm';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createClient, type Client } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { openDb } from '@finanzas/core/db/node';
import * as s from '@finanzas/core/db/schema';
import { findOrCreateCategory } from '@finanzas/core/features/categories';
import { createEntry, deleteEntry, materializeRecurrences, updateEntry } from '@finanzas/core/features/entries';
import { setBudget } from '@finanzas/core/features/reports';
import { syncConnection } from '@finanzas/core/features/sync';
import { createTag } from '@finanzas/core/features/manage';
import { mockClient } from '@finanzas/core/pluggy/mock';
import { libsqlSync } from '@finanzas/core/sync/libsql';
import { applyChanges, changesSince, latestSeq, snapshot } from '@finanzas/core/sync/merge';
import { installTracking } from '@finanzas/core/sync/tracking';

/** O celular agora importa do banco e cria cadastros: os dois lados fazem a mesma coisa sem se ver. */
const folder = mkdtempSync(join(tmpdir(), 'finanzas-both-'));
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
type Device = Awaited<ReturnType<typeof device>>;

const wait = () => new Promise((done) => setTimeout(done, 5));
let pc: Device;
let phone: Device;
let cursor: { pc: number; phone: number };
let connection: number;

async function round() {
  const toPc = await applyChanges(pc.sync, await changesSince(phone.sync, cursor.phone));
  const toPhone = await applyChanges(phone.sync, await changesSince(pc.sync, cursor.pc));
  cursor = { pc: await latestSeq(pc.sync.query), phone: await latestSeq(phone.sync.query) };
  expect([...toPc.conflicts, ...toPhone.conflicts]).toEqual([]);
}
const bank = (d: Device) => syncConnection(d.db, mockClient('2026-03-20'), connection, '2026-03-20', null);
const all = async (d: Device) => (await d.db.select().from(s.entries)).map((e) => `${e.id} ${e.description} ${e.categoryId} ${e.type}`).sort();
const imported = async (d: Device) => (await d.db.select().from(s.bankTransactions).where(isNotNull(s.bankTransactions.entryId)))[0]!.entryId!;

beforeEach(async () => {
  pc = await device();
  connection = (await pc.db.insert(s.connections).values({ itemId: 'item-ficticio', name: 'Banco' }).returning())[0]!.id;
  phone = await device();
  const copy = await snapshot(pc.sync);
  await applyChanges(phone.sync, copy.changes, { replace: true });
  cursor = { pc: copy.seq, phone: await latestSeq(phone.sync.query) };
  await wait();
});

describe('o mesmo registro criado nos dois lados', () => {
  it('não duplica a transação importada pelos dois', async () => {
    await bank(pc);
    await wait();
    await bank(phone);
    const count = (await all(pc)).length;
    await round();
    await round();
    expect(await all(pc)).toHaveLength(count);
    expect(await all(phone)).toEqual(await all(pc));
  });

  it('a importação posterior não desfaz a categoria que você escolheu', async () => {
    await bank(pc);
    const id = await imported(pc);
    const mine = await findOrCreateCategory(pc.db, 'Minha escolha', 'expense');
    await updateEntry(pc.db, id, { categoryId: mine, description: 'Renomeado' });
    await wait();
    await bank(phone);
    await round();
    await round();
    for (const d of [pc, phone]) {
      const [e] = await d.db.select().from(s.entries).where(eq(s.entries.id, id));
      expect(e).toMatchObject({ categoryId: mine, description: 'Renomeado' });
    }
  });

  it('o que foi apagado não volta com a importação do outro lado', async () => {
    await bank(pc);
    const id = await imported(pc);
    await deleteEntry(pc.db, id);
    await wait();
    await bank(phone);
    await round();
    await round();
    for (const d of [pc, phone]) expect(await d.db.select().from(s.entries).where(eq(s.entries.id, id))).toEqual([]);
  });

  it('junta a mesma tag, o mesmo limite e a mesma conta fixa', async () => {
    const [account] = await pc.db.insert(s.accounts).values({ name: 'Conta Exemplo', kind: 'account' }).returning();
    await createEntry(pc.db, { type: 'expense', description: 'Aluguel', amountCents: 100, date: '2026-03-05', accountId: account!.id, repeat: 'monthly' });
    await round();
    const food = (await pc.db.select().from(s.categories).where(eq(s.categories.name, 'Alimentação')))[0]!.id;
    for (const d of [pc, phone]) {
      await createTag(d.db, 'viagem');
      await setBudget(d.db, food, '2026-04', 5000);
      await materializeRecurrences(d.db, '2027-03-01');
      await wait();
    }
    await round();
    await round();
    expect(await phone.db.select().from(s.tags)).toEqual(await pc.db.select().from(s.tags));
    expect(await phone.db.select().from(s.budgets)).toEqual(await pc.db.select().from(s.budgets));
    expect(await all(phone)).toEqual(await all(pc));

    // limite apagado e recriado continua valendo
    await setBudget(phone.db, food, '2026-04', 0);
    await wait();
    await setBudget(phone.db, food, '2026-04', 7000);
    await round();
    expect((await pc.db.select().from(s.budgets)).map((b) => b.limitCents)).toEqual([7000]);
  });
});
