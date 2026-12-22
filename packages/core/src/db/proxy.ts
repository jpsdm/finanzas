import { drizzle } from 'drizzle-orm/sqlite-proxy';
import { migrations } from './migrations.gen';
import * as schema from './schema';
import { ensureSystemCategories, seedCategories } from './seed';
import type { Database } from './types';

/** Uma consulta no SQLite do aparelho. As linhas vêm como listas de valores, na ordem das colunas. */
export type Exec = (sql: string, params: unknown[], method: 'run' | 'all' | 'values' | 'get') => Promise<{ rows: unknown[] }>;

/** Fila: uma coisa de cada vez na conexão. */
export function createLock() {
  let last: Promise<unknown> = Promise.resolve();
  return <T>(task: () => Promise<T>): Promise<T> => {
    const next = last.then(task, task);
    last = next.catch(() => {});
    return next;
  };
}

/**
 * Banco sobre um driver assíncrono qualquer. Como é uma conexão só, o que chega de fora
 * espera a transação aberta terminar. Dentro de uma transação use sempre o `tx`: usar `db` trava.
 */
export function proxyDatabase(exec: Exec, lock = createLock()): Database {
  const inside = drizzle(exec, { schema });
  const outside = drizzle((sql, params, method) => lock(() => exec(sql, params, method)), { schema });
  outside.transaction = ((run, config) => lock(() => inside.transaction(run, config))) as typeof inside.transaction;
  return outside as unknown as Database;
}

export async function migrateProxy(exec: Exec) {
  await exec('CREATE TABLE IF NOT EXISTS __drizzle_migrations (id integer PRIMARY KEY AUTOINCREMENT, hash text NOT NULL, created_at numeric)', [], 'run');
  const { rows } = await exec('SELECT max(created_at) FROM __drizzle_migrations', [], 'all');
  const applied = Number((rows[0] as unknown[] | undefined)?.[0] ?? 0);
  for (const migration of migrations.filter((m) => m.when > applied)) {
    // recriar tabela exige as chaves estrangeiras desligadas, e isso só vale fora de transação
    await exec('PRAGMA foreign_keys=OFF', [], 'run');
    await exec('BEGIN', [], 'run');
    try {
      for (const statement of migration.statements) await exec(statement, [], 'run');
      await exec('INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)', [migration.tag, migration.when], 'run');
      await exec('COMMIT', [], 'run');
    } catch (error) {
      await exec('ROLLBACK', [], 'run');
      throw error;
    } finally {
      await exec('PRAGMA foreign_keys=ON', [], 'run');
    }
  }
}

/** `lock` é a fila da conexão: passe a mesma para quem mais usar o banco (a sincronização). */
export async function openProxy(exec: Exec, lock = createLock()): Promise<Database> {
  await exec('PRAGMA foreign_keys=ON', [], 'run');
  await migrateProxy(exec);
  const db = proxyDatabase(exec, lock);
  await seedCategories(db);
  await ensureSystemCategories(db);
  return db;
}
