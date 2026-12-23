import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createClient } from '@libsql/client';
import { expect, it } from 'vitest';
import { installTracking } from '@finanzas/core/sync/tracking';
import { libsqlSync } from '@finanzas/core/sync/libsql';
import { openDb } from '@/db/client';
import { copyTo } from '@/features/backup';

it('a cópia sobrescreve a anterior e não leva a chave de pareamento', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'finanzas-copy-'));
  const db = await openDb(`file:${join(folder, 'atual.db')}`);
  const sync = libsqlSync(db.$client);
  await installTracking(sync);
  await sync.query('CREATE TABLE sync_pairing (id INTEGER PRIMARY KEY, key TEXT)');
  await sync.query("INSERT INTO sync_pairing VALUES (1, 'segredo')");
  const path = join(folder, 'copia.db');
  writeFileSync(path, 'velho');
  await copyTo(db, path);
  await copyTo(db, path);
  const copy = createClient({ url: `file:${path}` });
  const left = await copy.execute("SELECT name FROM sqlite_master WHERE name LIKE 'sync%'");
  copy.close();
  expect(left.rows).toEqual([]);
});
