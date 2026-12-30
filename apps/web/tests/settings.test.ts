import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { openDb, type Database } from '@/db/client';
import * as s from '@finanzas/core/db/schema';
import { exportBackup, restoreBackup } from '@/features/backup';
import { categorize } from '@finanzas/core/features/categorize';
import { createEntry } from '@finanzas/core/features/entries';
import { aiSettings, setAiSetting } from '@finanzas/core/features/settings';
import { suggestCategory } from '@finanzas/core/features/suggest';

const folder = mkdtempSync(join(tmpdir(), 'finanzas-test-'));
const previous = process.env.FINANZAS_DB;
process.env.FINANZAS_DB = `file:${join(folder, 'atual.db')}`;
afterAll(() => {
  if (previous === undefined) delete process.env.FINANZAS_DB;
  else process.env.FINANZAS_DB = previous;
});

let db: Database;
let account: number;
let n = 0;
beforeEach(async () => {
  db = await openDb(`file:${join(folder, `banco-${n++}.db`)}`);
  account = (await db.insert(s.accounts).values({ name: 'Conta Exemplo', kind: 'account' }).returning())[0]!.id;
});

const add = (description: string) =>
  createEntry(db, { type: 'expense', description, amountCents: 1000, date: '2026-03-10', accountId: account });

describe('IA desligada', () => {
  it('não pergunta à IA nem reaproveita o que ela já respondeu', async () => {
    const [category] = await db.select().from(s.categories).where(eq(s.categories.name, 'Lazer'));
    let calls = 0;
    const classify = async (items: unknown[]) => (calls++, items.map(() => category!.id));
    expect(await suggestCategory(db, 'Cinema Lua', 'expense', classify)).toMatchObject({ source: 'ai' });
    expect(await suggestCategory(db, 'Cinema Lua', 'expense', null, false)).toBeNull();
    await add('Cinema Lua');
    expect(await categorize(db, [account], null, false)).toMatchObject({ ai: 0, pending: 1 });
    expect(await categorize(db, [account], classify)).toMatchObject({ ai: 1 });
    expect(calls).toBe(1);
  });

  it('cada função liga e desliga sozinha', async () => {
    expect(await aiSettings(db)).toEqual({ categorize: true, suggest: true, budget: true, health: true });
    await setAiSetting(db, 'suggest', false);
    expect(await aiSettings(db)).toEqual({ categorize: true, suggest: false, budget: true, health: true });
  });
});

describe('backup', () => {
  it('volta exatamente ao que foi exportado e guarda uma cópia antes', async () => {
    const [first] = await add('Curso');
    const [second] = await add('Outro');
    await db.update(s.entries).set({ salaryEntryId: second }).where(eq(s.entries.id, first!));
    const [tag] = await db.insert(s.tags).values({ name: 'estudo' }).returning();
    await db.insert(s.entryTags).values({ entryId: first!, tagId: tag!.id });
    const dump = async () => ({ entries: await db.select().from(s.entries), links: await db.select().from(s.entryTags) });
    const before = await dump();
    const file = await exportBackup(db);

    await db.delete(s.entries);
    await add('Depois do backup');
    await restoreBackup(db, file);

    expect(await dump()).toEqual(before);
    expect(readdirSync(folder).some((name) => name.startsWith('antes-de-importar-'))).toBe(true);
  });

  it('importa um banco grande em poucos segundos', async () => {
    for (let i = 0; i < 20; i++) {
      await db.insert(s.entries).values(
        Array.from({ length: 500 }, (_, n) => ({ type: 'expense' as const, description: `Compra ${i}-${n}`, amountCents: 100, date: '2026-03-10', accountId: account })),
      );
    }
    const file = await exportBackup(db);
    await restoreBackup(db, file);
    expect(await db.$count(s.entries)).toBe(10000);
    // as chaves voltam a valer depois da importação
    await expect(db.insert(s.entries).values({ type: 'expense', description: 'x', amountCents: 1, date: '2026-03-10', accountId: 999 })).rejects.toThrow();
  }, 15000);

  it('recusa arquivo que não é do app, sem mudar nada', async () => {
    await add('Fica');
    await expect(restoreBackup(db, new TextEncoder().encode('qualquer coisa'))).rejects.toThrow('não é um backup');
    expect(await db.select().from(s.entries)).toHaveLength(1);
  });

  it('aceita backup de uma versão anterior', async () => {
    const old = await openDb(`file:${join(folder, 'antigo.db')}`);
    // como estava antes da tabela de configurações e de tudo o que veio depois dela
    await old.$client.execute('DROP TABLE settings');
    await old.$client.execute('ALTER TABLE settlements DROP COLUMN payer_id');
    await old.$client.execute('DELETE FROM __drizzle_migrations WHERE created_at IN (SELECT created_at FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 2)');
    const file = await exportBackup(old);
    await add('Some');
    await restoreBackup(db, file);
    expect(await db.select().from(s.entries)).toHaveLength(0);
  });
});
