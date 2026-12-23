import { applyChanges, changesSince, latestSeq } from './merge';
import { CHECK_PATH, open, PATH, seal, type CheckReply, type Pairing, type PhoneInfo, type Request, type Response } from './protocol';
import type { SyncDb } from './sql';
import { installTracking } from './tracking';

/** Envia os bytes ao computador e devolve a resposta; cada app usa o seu `fetch`. */
export type Send = (url: string, body: Uint8Array) => Promise<Uint8Array>;
export type Peer = Pairing & { theirSeq: number | null; ourSeq: number; lastSyncAt: number | null; device: string; counter: number };
export type Summary = { sent: number; received: number; first: boolean; conflicts: string[] };

const prepare = (db: SyncDb) =>
  db.query(
    'CREATE TABLE IF NOT EXISTS sync_peer (id INTEGER PRIMARY KEY CHECK (id = 1), host TEXT NOT NULL, port INTEGER NOT NULL, key TEXT NOT NULL, their_seq INTEGER, our_seq INTEGER NOT NULL, last_sync_at INTEGER, device TEXT NOT NULL, counter INTEGER NOT NULL)',
  );

export async function getPeer(db: SyncDb): Promise<Peer | null> {
  await prepare(db);
  const [row] = await db.query('SELECT * FROM sync_peer');
  if (!row) return null;
  return {
    host: String(row.host),
    port: Number(row.port),
    key: String(row.key),
    theirSeq: row.their_seq === null ? null : Number(row.their_seq),
    ourSeq: Number(row.our_seq),
    lastSyncAt: row.last_sync_at === null ? null : Number(row.last_sync_at),
    device: String(row.device),
    counter: Number(row.counter),
  };
}

/** Pareamento novo recomeça do zero: a próxima sincronização copia o computador. */
export async function pair(db: SyncDb, pairing: Pairing) {
  await prepare(db);
  await installTracking(db);
  await db.query('INSERT OR REPLACE INTO sync_peer VALUES (1, ?, ?, ?, NULL, 0, NULL, ?, 0)', [pairing.host, pairing.port, pairing.key, crypto.randomUUID()]);
}

export const forget = (db: SyncDb) => db.query('DELETE FROM sync_peer');

/** Uma ida e volta: manda o que mudou aqui e recebe o que mudou lá. */
export async function syncWithPeer(db: SyncDb, send: Send, schema: number, info?: PhoneInfo): Promise<Summary> {
  const peer = await getPeer(db);
  if (!peer) throw new Error('Pareie com o computador antes');
  const first = peer.theirSeq === null;
  // o que for editado durante a viagem fica acima desta marca e vai na próxima
  const mark = await latestSeq(db.query);
  const changes = first ? [] : await changesSince(db, peer.ourSeq);
  const counter = peer.counter + 1;
  // gravado antes de enviar: se a resposta se perder, o próximo pedido já vai com número novo
  await db.query('UPDATE sync_peer SET counter = ?', [counter]);
  const request: Request = { version: 1, device: peer.device, counter, schema, clock: Date.now(), since: peer.theirSeq, changes, info };
  const response = open<Response>(peer.key, await send(`http://${peer.host}:${peer.port}${PATH}`, seal(peer.key, request)));
  if (!response.ok) throw new Error(response.error);
  if (response.counter !== counter) throw new Error('Resposta antiga do computador. Sincronize de novo');
  const result = await applyChanges(db, response.changes, { offset: Date.now() - response.clock, replace: first });
  const ourSeq = first ? await latestSeq(db.query) : mark;
  await db.query('UPDATE sync_peer SET their_seq = ?, our_seq = ?, last_sync_at = ?', [response.seq, ourSeq, Date.now()]);
  return { sent: response.applied, received: result.changed, first, conflicts: [...response.conflicts, ...result.conflicts] };
}

/** O computador pediu para sincronizar? Antes da primeira cópia não vale: ela substitui os dados daqui. */
export async function syncWanted(db: SyncDb, send: Send): Promise<boolean> {
  const peer = await getPeer(db);
  if (!peer || peer.theirSeq === null) return false;
  const reply = await send(`http://${peer.host}:${peer.port}${CHECK_PATH}`, seal(peer.key, { device: peer.device }));
  return open<CheckReply>(peer.key, reply).wanted;
}
