import { openDatabaseAsync } from 'expo-sqlite';
import { openProxy, type Exec } from '@finanzas/core/db/proxy';
import type { Database } from '@finanzas/core/db/types';

async function open(): Promise<Database> {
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
  return openProxy(exec);
}

let database: Promise<Database> | undefined;
export const getDb = () => (database ??= open());
