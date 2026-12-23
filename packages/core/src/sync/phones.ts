/**
 * Os aparelhos que sincronizam com o computador. Tabelas `sync_` não vão para o celular nem para o backup,
 * e esta é criada na hora (não por migration) para não exigir atualizar os dois lados juntos.
 */
import type { PhoneInfo } from './protocol';
import type { SyncDb } from './sql';

export type Phone = { device: string; kind: PhoneInfo['kind'] | null; model: string | null; ip: string | null; lastSyncAt: number | null; wanted: boolean };

const prepare = (db: SyncDb) =>
  db.query(
    'CREATE TABLE IF NOT EXISTS sync_phones (device TEXT PRIMARY KEY, install TEXT, kind TEXT, model TEXT, ip TEXT, last_sync_at INTEGER, wanted INTEGER NOT NULL DEFAULT 0, forgotten INTEGER NOT NULL DEFAULT 0)',
  );

export async function listPhones(db: SyncDb): Promise<Phone[]> {
  await prepare(db);
  const rows = await db.query('SELECT * FROM sync_phones WHERE forgotten = 0 ORDER BY last_sync_at DESC');
  const text = (value: unknown) => (value ? String(value) : null);
  return rows.map((r) => ({
    device: String(r.device),
    kind: text(r.kind) as Phone['kind'],
    model: text(r.model),
    ip: text(r.ip),
    lastSyncAt: r.last_sync_at === null ? null : Number(r.last_sync_at),
    wanted: Boolean(Number(r.wanted)),
  }));
}

export async function phoneState(db: SyncDb, device: string) {
  await prepare(db);
  const [row] = await db.query('SELECT wanted, forgotten FROM sync_phones WHERE device = ?', [device]);
  return { wanted: Boolean(Number(row?.wanted ?? 0)), forgotten: Boolean(Number(row?.forgotten ?? 0)) };
}

/** O pedido chegou: anota quem é e consome o "sincronizar novamente". */
export async function seen(db: SyncDb, device: string, info: PhoneInfo | undefined, address: string | undefined) {
  await prepare(db);
  await db.query('INSERT OR IGNORE INTO sync_phones (device) VALUES (?)', [device]);
  await db.query('UPDATE sync_phones SET install = coalesce(?, install), kind = coalesce(?, kind), model = coalesce(?, model), ip = coalesce(?, ip), wanted = 0 WHERE device = ?', [
    info?.id ?? null,
    info?.kind ?? null,
    info?.model || null,
    info?.ip || address || null,
    device,
  ]);
}

export async function synced(db: SyncDb, device: string, info: PhoneInfo | undefined, firstCopy: boolean) {
  await db.query('UPDATE sync_phones SET last_sync_at = ? WHERE device = ?', [Date.now(), device]);
  // parear de novo cria outro identificador: o registro antigo do mesmo aparelho deixa de valer
  if (firstCopy && info?.id) await db.query('UPDATE sync_phones SET forgotten = 1 WHERE install = ? AND device <> ?', [info.id, device]);
}

/** Só marca: apagar deixaria o aparelho voltar, porque a chave é a mesma. */
export async function forgetPhone(db: SyncDb, device: string) {
  await prepare(db);
  await db.query('UPDATE sync_phones SET forgotten = 1 WHERE device = ?', [device]);
}

export async function requestSync(db: SyncDb, device: string) {
  await prepare(db);
  await db.query('UPDATE sync_phones SET wanted = 1 WHERE device = ? AND forgotten = 0', [device]);
}

export async function clearPhones(db: SyncDb) {
  await prepare(db);
  await db.query('DELETE FROM sync_phones');
}
