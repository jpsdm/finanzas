import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { openDb, type NodeDatabase } from '@finanzas/core/db/node';
import { repoRoot } from '@finanzas/core/db/paths';

export { openDb };
export type Database = NodeDatabase;

/** o banco fica na raiz do repositório; um caminho relativo em FINANZAS_DB parte dela */
export function databaseUrl() {
  const url = process.env.FINANZAS_DB ?? 'file:data/finanzas.db';
  const path = url.replace(/^file:/, '');
  return /^([a-z]:|[\\/])/i.test(path) ? url : `file:${join(repoRoot(), path)}`;
}

// a chave muda a cada migration, para o `next dev` aplicar a nova sem reiniciar
const globalForDb = globalThis as unknown as { finanzasDb0008?: Promise<Database> };

export function getDb(): Promise<Database> {
  if (!globalForDb.finanzasDb0008) {
    mkdirSync(join(repoRoot(), 'data'), { recursive: true });
    globalForDb.finanzasDb0008 = openDb(databaseUrl());
  }
  return globalForDb.finanzasDb0008;
}
