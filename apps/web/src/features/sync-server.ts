import { createServer, type IncomingMessage, type Server } from 'node:http';
import { networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { migrations } from '@finanzas/core/db/migrations.gen';
import { handleSync } from '@finanzas/core/sync/host';
import { libsqlSync } from '@finanzas/core/sync/libsql';
import { clearPhones, forgetPhone, listPhones, phoneState, requestSync } from '@finanzas/core/sync/phones';
import { CHECK_PATH, newKey, open, PATH, seal, SYNC_PORT, type Check, type Request, type Response } from '@finanzas/core/sync/protocol';
import { installTracking } from '@finanzas/core/sync/tracking';
import { databaseUrl, getDb } from '@/db/client';
import { copyTo } from './backup';

const MAX = 32 * 1024 * 1024;
const port = () => Number(process.env.FINANZAS_SYNC_PORT) || SYNC_PORT;

const state = globalThis as unknown as { finanzasSyncServer?: Server; finanzasSyncError?: string };

/** a chave fica numa tabela `sync_`, que não vai para o celular nem para o backup */
async function query() {
  const db = libsqlSync((await getDb()).$client);
  await db.query('CREATE TABLE IF NOT EXISTS sync_pairing (id INTEGER PRIMARY KEY CHECK (id = 1), key TEXT NOT NULL, host TEXT)');
  return db;
}

export async function pairingStatus() {
  const [row] = await (await query()).query('SELECT key, host FROM sync_pairing');
  const addresses = Object.values(networkInterfaces())
    .flatMap((list) => list ?? [])
    .filter((a) => a.family === 'IPv4' && !a.internal)
    .map((a) => a.address)
    // redes domésticas primeiro: placas virtuais costumam usar as outras faixas
    .sort((a, b) => Number(b.startsWith('192.168.')) - Number(a.startsWith('192.168.')));
  return {
    key: row ? String(row.key) : null,
    host: row?.host ? String(row.host) : (addresses[0] ?? ''),
    addresses,
    port: port(),
    listening: Boolean(state.finanzasSyncServer?.listening),
    error: state.finanzasSyncError,
    phones: await listPhones(await query()),
  };
}

export async function enablePairing(host: string) {
  const db = await query();
  await installTracking(db);
  await db.query('INSERT INTO sync_pairing VALUES (1, ?, ?) ON CONFLICT (id) DO UPDATE SET host = excluded.host', [newKey(), host.trim() || null]);
  await startSyncServer();
}

/** Desliga e esquece a chave: o celular precisa parear de novo. */
export async function disablePairing() {
  const db = await query();
  await db.query('DELETE FROM sync_pairing');
  await clearPhones(db);
  state.finanzasSyncServer?.close();
  state.finanzasSyncServer = undefined;
  state.finanzasSyncError = undefined;
}

export const forgetDevice = async (device: string) => forgetPhone(await query(), device);
export const syncDevice = async (device: string) => requestSync(await query(), device);

function body(request: IncomingMessage) {
  return new Promise<Buffer>((resolve, reject) => {
    const parts: Buffer[] = [];
    let size = 0;
    request.on('data', (part: Buffer) => {
      size += part.length;
      if (size > MAX) request.destroy(new Error('grande demais'));
      else parts.push(part);
    });
    request.on('end', () => resolve(Buffer.concat(parts)));
    request.on('error', reject);
  });
}

// um celular de cada vez
let queue: Promise<unknown> = Promise.resolve();

/** "o computador pediu para sincronizar?" Não mexe em nada. */
async function check(bytes: Uint8Array): Promise<Uint8Array | null> {
  const db = await query();
  const [row] = await db.query('SELECT key FROM sync_pairing');
  if (!row) return null;
  const key = String(row.key);
  let request: Check;
  try {
    request = open<Check>(key, bytes);
  } catch {
    return null;
  }
  const phone = await phoneState(db, String(request.device));
  return seal(key, { wanted: phone.wanted && !phone.forgotten });
}

async function answer(bytes: Uint8Array, address?: string): Promise<Uint8Array | null> {
  const db = await query();
  const [row] = await db.query('SELECT key FROM sync_pairing');
  if (!row) return null;
  const key = String(row.key);
  let request: Request;
  try {
    request = open<Request>(key, bytes);
  } catch {
    return null;
  }
  let response: Response;
  try {
    response = await handleSync(db, request, migrations.length, async () => {
      // antes de receber mudanças do celular, guarda como estava
      await copyTo(await getDb(), join(dirname(databaseUrl().replace(/^file:/, '')), 'antes-de-sincronizar.db'));
    }, address);
  } catch (error) {
    console.error('Sincronização com o celular:', error);
    response = { ok: false, error: `O computador não conseguiu sincronizar: ${(error as Error).message}` };
  }
  return seal(key, response);
}

/** Porta só da sincronização, aberta na rede local; o app continua só no próprio computador. */
export async function startSyncServer() {
  if (state.finanzasSyncServer) return;
  const [row] = await (await query()).query('SELECT 1 FROM sync_pairing');
  if (!row) return;
  // uma atualização do app pode ter criado colunas ou recriado tabelas
  await installTracking(await query());
  const server = createServer((request, response) => {
    void (async () => {
      if (request.method !== 'POST' || (request.url !== PATH && request.url !== CHECK_PATH)) return response.writeHead(404).end();
      const bytes = await body(request);
      // no Docker este endereço costuma ser o da rede do contêiner; o celular informa o dele
      const address = request.socket.remoteAddress?.replace(/^::ffff:/, '');
      const next = queue.then(() => (request.url === CHECK_PATH ? check(bytes) : answer(bytes, address)));
      queue = next.catch(() => {});
      const reply = await next;
      if (!reply) return response.writeHead(403).end();
      response.writeHead(200, { 'content-type': 'application/octet-stream' }).end(reply);
    })().catch((error) => {
      console.error('Sincronização com o celular:', error);
      response.writeHead(500).end();
    });
  });
  state.finanzasSyncError = undefined;
  server.on('error', (error) => {
    state.finanzasSyncError = `Não foi possível abrir a porta ${port()}: ${error.message}`;
    state.finanzasSyncServer = undefined;
  });
  server.listen(port(), '0.0.0.0');
  server.unref();
  state.finanzasSyncServer = server;
}
