/** O caminho do celular (sqlite-proxy) rodando sobre o SQLite do Node, para os mesmos testes. */
import { DatabaseSync } from 'node:sqlite';
import { openProxy, type Exec } from '@finanzas/core/db/proxy';
import type { Database as Generic } from '@finanzas/core/db/types';

export async function openDb(url: string) {
  const sqlite = new DatabaseSync(url.replace(/^file:/, ''));
  const exec: Exec = async (sql, params, method) => {
    const statement = sqlite.prepare(sql);
    statement.setReturnArrays(true);
    const values = params as (string | number | null)[];
    if (method === 'run') return statement.run(...values), { rows: [] };
    if (method === 'get') return { rows: statement.get(...values) as unknown as unknown[] };
    return { rows: statement.all(...values) as unknown[] };
  };
  return openProxy(exec);
}

export type Database = Generic;
export type NodeDatabase = Generic;
