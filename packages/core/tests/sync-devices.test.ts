import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createClient, type Client } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { openDb } from '@finanzas/core/db/node';
import * as s from '@finanzas/core/db/schema';
import { applyChanges, changesSince, latestSeq, snapshot } from '@finanzas/core/sync/merge';
import type { SyncDb } from '@finanzas/core/sync/sql';
import { installTracking } from '@finanzas/core/sync/tracking';
import { libsqlSync } from '@finanzas/core/sync/libsql';

const folder = mkdtempSync(join(tmpdir(), 'finanzas-sync-'));
const open: Client[] = [];
afterAll(() => {
  open.forEach((c) => c.close());
  try {
    rmSync(folder, { recursive: true, force: true });
  } catch {
    // o Windows às vezes ainda segura o arquivo
  }
});

let n = 0;
async function device(from?: string) {
  const path = join(folder, `d${n++}.db`);
  if (from) copyFileSync(from, path);
  await openDb(`file:${path}`);
  const client = createClient({ url: `file:${path}` });
  open.push(client);
  const sync = libsqlSync(client);
  await installTracking(sync);
  return { path, db: drizzle(client, { schema: s }), sync };
}

type Device = Awaited<ReturnType<typeof device>>;
const wait = () => new Promise((done) => setTimeout(done, 5));
let pc: Device;
let phone: Device;
let account: number;
let entry: number;
let food: number;
let cursor: { pc: number; phone: number };

/** uma rodada, como o celular faz */
async function round() {
  const fromPhone = await changesSince(phone.sync, cursor.phone);
  const toPc = await applyChanges(pc.sync, fromPhone);
  const fromPc = await changesSince(pc.sync, cursor.pc);
  const toPhone = await applyChanges(phone.sync, fromPc);
  cursor = { pc: await latestSeq(pc.sync.query), phone: await latestSeq(phone.sync.query) };
  return { pc: toPc.changed, phone: toPhone.changed, conflicts: [...toPc.conflicts, ...toPhone.conflicts] };
}

const row = async (d: Device, id: number) => (await d.db.select().from(s.entries).where(eq(s.entries.id, id)))[0];
const add = async (d: Device, description: string) =>
  (await d.db.insert(s.entries).values({ type: 'expense', description, amountCents: 1000, date: '2026-03-10', accountId: account }).returning())[0]!.id;

beforeEach(async () => {
  pc = await device();
  account = (await pc.db.insert(s.accounts).values({ name: 'Conta Exemplo', kind: 'account' }).returning())[0]!.id;
  food = (await pc.db.select().from(s.categories).where(eq(s.categories.name, 'Alimentação')))[0]!.id;
  entry = await add(pc, 'Mercado Exemplo');
  phone = await device();
  const copy = await snapshot(pc.sync);
  await applyChanges(phone.sync, copy.changes, { replace: true });
  cursor = { pc: copy.seq, phone: await latestSeq(phone.sync.query) };
  await wait();
});

describe('sincronizar PC e celular', () => {
  it('a primeira cópia deixa o celular igual, e sincronizar de novo não muda nada', async () => {
    expect(await phone.db.select().from(s.entries)).toEqual(await pc.db.select().from(s.entries));
    expect(await phone.db.select().from(s.categories)).toEqual(await pc.db.select().from(s.categories));
    expect(await round()).toEqual({ pc: 0, phone: 0, conflicts: [] });
  });

  it('criações dos dois lados chegam ao outro, com ids diferentes', async () => {
    const a = await add(pc, 'No PC');
    const b = await add(phone, 'No celular');
    expect(a).not.toBe(b);
    expect(await round()).toMatchObject({ pc: 1, phone: 1, conflicts: [] });
    expect(await row(pc, b)).toMatchObject({ description: 'No celular' });
    expect(await row(phone, a)).toMatchObject({ description: 'No PC' });
    expect(await round()).toEqual({ pc: 0, phone: 0, conflicts: [] });
  });

  it('campos diferentes da mesma despesa: os dois valem', async () => {
    await pc.db.update(s.entries).set({ categoryId: food, categorySource: 'user' }).where(eq(s.entries.id, entry));
    await wait();
    await phone.db.update(s.entries).set({ paid: true }).where(eq(s.entries.id, entry));
    await round();
    for (const d of [pc, phone]) expect(await row(d, entry)).toMatchObject({ paid: true, categoryId: food, categorySource: 'user' });
  });

  it('mesmo campo: vence a alteração mais recente', async () => {
    await pc.db.update(s.entries).set({ description: 'antigo' }).where(eq(s.entries.id, entry));
    await wait();
    await phone.db.update(s.entries).set({ description: 'novo' }).where(eq(s.entries.id, entry));
    await round();
    for (const d of [pc, phone]) expect(await row(d, entry)).toMatchObject({ description: 'novo' });
  });

  it('apagar chega ao outro lado; editar depois de apagado traz de volta', async () => {
    await phone.db.delete(s.entries).where(eq(s.entries.id, entry));
    await round();
    expect(await row(pc, entry)).toBeUndefined();

    const other = await add(pc, 'Outra');
    await round();
    await pc.db.delete(s.entries).where(eq(s.entries.id, other));
    await wait();
    await phone.db.update(s.entries).set({ paid: true }).where(eq(s.entries.id, other));
    await round();
    await round();
    for (const d of [pc, phone]) expect(await row(d, other)).toMatchObject({ paid: true });
  });

  it('um lado apaga a conta e o outro lança nela: não trava, e os dois ficam iguais', async () => {
    await pc.db.delete(s.accounts).where(eq(s.accounts.id, account));
    await wait();
    await add(phone, 'Órfã');
    await round();
    await round();
    expect(await pc.db.select().from(s.entries)).toEqual([]);
    expect(await phone.db.select().from(s.entries)).toEqual([]);
  });
});
