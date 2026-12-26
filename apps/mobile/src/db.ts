import { openDatabaseAsync } from 'expo-sqlite';
import { ensureSystemCategories, seedCategories } from '@finanzas/core/db/seed';
import { resetStatements } from '@finanzas/core/features/maintenance';
import { createLock, openProxy, type Exec } from '@finanzas/core/db/proxy';
import type { Database } from '@finanzas/core/db/types';
import { getPeer } from '@finanzas/core/sync/client';
import type { Row, SyncDb, Value } from '@finanzas/core/sync/sql';
import { installTracking } from '@finanzas/core/sync/tracking';

async function open(): Promise<{ db: Database; sync: SyncDb; wipe: () => Promise<void> }> {
  const sqlite = await openDatabaseAsync('finanzas.db');
  const exec: Exec = async (sql, params, method) => {
    const statement = await sqlite.prepareAsync(sql);
    try {
      // em lista de valores: é o que o Drizzle espera
      const result = await statement.executeForRawResultAsync(params as never[]);
      if (method === 'run') return { rows: [] };
      const rows = await result.getAllAsync();
      return { rows: method === 'get' ? (rows[0] as unknown[]) : rows };
    } finally {
      await statement.finalizeAsync();
    }
  };

  // as telas e a sincronização usam a mesma conexão, então dividem a mesma fila
  const lock = createLock();
  const db = await openProxy(exec, lock);
  const query = (sql: string, params: Value[] = []) => sqlite.getAllAsync<Row>(sql, params);
  const sync: SyncDb = {
    query: (sql, params) => lock(() => query(sql, params)),
    transaction: (run) =>
      lock(async () => {
        await sqlite.execAsync('BEGIN');
        try {
          const result = await run(query);
          await sqlite.execAsync('COMMIT');
          return result;
        } catch (error) {
          await sqlite.execAsync('ROLLBACK');
          throw error;
        }
      }),
  };
  // depois de uma atualização do app, os gatilhos precisam conhecer as colunas novas
  if (await getPeer(sync)) await installTracking(sync);
  /** esvazia o banco e volta às categorias iniciais; o aparelho fica despareado */
  const wipe = async () => {
    // tudo numa vez só na fila: o `foreign_keys` vale para a conexão e não muda dentro de transação
    await lock(async () => {
      const statements = await resetStatements(query);
      await sqlite.execAsync('PRAGMA foreign_keys=OFF');
      try {
        await sqlite.execAsync('BEGIN');
        try {
          for (const statement of statements) await sqlite.execAsync(statement);
          await sqlite.execAsync('COMMIT');
        } catch (error) {
          await sqlite.execAsync('ROLLBACK');
          throw error;
        }
      } finally {
        await sqlite.execAsync('PRAGMA foreign_keys=ON');
      }
      await sqlite.execAsync('VACUUM');
    });
    await seedCategories(db);
    await ensureSystemCategories(db);
  };
  return { db, sync, wipe };
}

let database: ReturnType<typeof open> | undefined;
const opened = () => (database ??= open());
export const getDb = async () => (await opened()).db;
export const getSyncDb = async () => (await opened()).sync;
export const wipeDb = async () => (await opened()).wipe();
