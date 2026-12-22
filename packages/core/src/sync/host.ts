import { applyChanges, changesSince, latestSeq, snapshot } from './merge';
import type { Request, Response } from './protocol';
import type { SyncDb } from './sql';

/** O lado do computador: junta o que o celular mandou e devolve o que ele ainda não tem. */
export async function handleSync(db: SyncDb, request: Request, schema: number, beforeApply?: () => Promise<void>): Promise<Response> {
  if (request.version !== 1 || request.schema !== schema) {
    return { ok: false, error: 'O computador e o celular estão em versões diferentes: atualize os dois' };
  }
  await db.query('CREATE TABLE IF NOT EXISTS sync_devices (device TEXT PRIMARY KEY, counter INTEGER NOT NULL)');
  const [known] = await db.query('SELECT counter FROM sync_devices WHERE device = ?', [request.device]);
  if (known && request.counter <= Number(known.counter)) return { ok: false, error: 'Pedido repetido. Sincronize de novo' };
  await db.query('INSERT OR REPLACE INTO sync_devices VALUES (?, ?)', [request.device, request.counter]);
  const counter = request.counter;
  if (request.since === null) {
    const copy = await snapshot(db);
    return { ok: true, counter, clock: Date.now(), seq: copy.seq, changes: copy.changes, applied: 0, conflicts: [] };
  }
  if (request.changes.length) await beforeApply?.();
  const result = await applyChanges(db, request.changes, { offset: Date.now() - request.clock });
  const changes = await changesSince(db, request.since);
  return { ok: true, counter, clock: Date.now(), seq: await latestSeq(db.query), changes, applied: result.changed, conflicts: result.conflicts };
}
