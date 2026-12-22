import { mkdirSync } from 'node:fs';
import { createClient } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';
import * as schema from './schema';
import { ensureSystemCategories, seedCategories } from './seed';

export async function openDb(url: string) {
  const db = drizzle(createClient({ url }), { schema });
  await migrate(db, { migrationsFolder: 'drizzle' });
  await seedCategories(db);
  await ensureSystemCategories(db);
  return db;
}

export type Database = Awaited<ReturnType<typeof openDb>>;
/** banco ou transação em andamento */
export type Db = Database | Parameters<Parameters<Database['transaction']>[0]>[0];

// a chave muda a cada migration, para o `next dev` aplicar a nova sem reiniciar
const globalForDb = globalThis as unknown as { finanzasDb0008?: Promise<Database> };

export function getDb(): Promise<Database> {
  if (!globalForDb.finanzasDb0008) {
    mkdirSync('data', { recursive: true });
    globalForDb.finanzasDb0008 = openDb(process.env.FINANZAS_DB ?? 'file:data/finanzas.db');
  }
  return globalForDb.finanzasDb0008;
}
