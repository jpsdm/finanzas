import { createClient } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { migrationsDir } from './paths';
import * as schema from './schema';
import { ensureSystemCategories, seedCategories } from './seed';

export async function openDb(url: string) {
  const db = drizzle(createClient({ url }), { schema });
  await migrate(db, { migrationsFolder: migrationsDir() });
  await seedCategories(db);
  await ensureSystemCategories(db);
  return db;
}

export type NodeDatabase = Awaited<ReturnType<typeof openDb>>;
/** o mesmo nome que o resto do código usa, com o driver do computador */
export type Database = NodeDatabase;
