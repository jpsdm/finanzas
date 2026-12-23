import type { Client } from '@libsql/client';
import type { Query, Row, SyncDb } from './sql';

const run = (execute: (statement: { sql: string; args: never[] }) => Promise<{ columns: string[]; rows: ArrayLike<unknown>[] }>): Query =>
  async (sql, params = []) => {
    const result = await execute({ sql, args: params as never[] });
    return result.rows.map((row) => Object.fromEntries(result.columns.map((c, i) => [c, row[i]])) as Row);
  };

/** A sincronização sobre o banco do computador. */
export function libsqlSync(client: Client): SyncDb {
  return {
    query: run((s) => client.execute(s)),
    async transaction(task) {
      const tx = await client.transaction('write');
      try {
        const result = await task(run((s) => tx.execute(s)));
        await tx.commit();
        return result;
      } catch (error) {
        await tx.rollback();
        throw error;
      } finally {
        tx.close();
      }
    },
  };
}
