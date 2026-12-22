import { classifierFromEnv } from '@finanzas/core/ai/client';
import type { Database } from '@finanzas/core/db/types';
import * as s from '@finanzas/core/db/schema';
import type { PluggyClient } from '@finanzas/core/pluggy/client';
import { clientFromEnv, syncConnection } from './sync';

const HOUR = 3_600_000;
/** a Pluggy renova os dados uma vez por dia */
const EVERY = 24 * HOUR;
/** depois de uma falha, não insiste a cada volta do relógio */
const RETRY = HOUR;

type Connection = typeof s.connections.$inferSelect;

/** Quando cada conexão será sincronizada: 24h depois da última (`lastAttempt`: falhas desde então). */
export function nextSyncAt(connection: Pick<Connection, 'lastSyncAt'>, lastAttempt = 0): number {
  const due = connection.lastSyncAt ? Date.parse(connection.lastSyncAt) + EVERY : 0;
  return lastAttempt ? Math.max(due, lastAttempt + RETRY) : due;
}

const shared = globalThis as unknown as { finanzasAutoSync?: ReturnType<typeof setInterval>; finanzasAttempts?: Map<number, number> };
export const attempts = (shared.finanzasAttempts ??= new Map<number, number>());

export async function runDueSyncs(db: Database, client: PluggyClient, now = Date.now(), classify = classifierFromEnv()) {
  let done = 0;
  // uma de cada vez: são poucas, e o banco é um arquivo só
  for (const connection of await db.select().from(s.connections)) {
    if (nextSyncAt(connection, attempts.get(connection.id)) > now) continue;
    attempts.set(connection.id, now);
    try {
      await syncConnection(db, client, connection.id, undefined, classify);
      attempts.delete(connection.id);
      done++;
    } catch (error) {
      // a mensagem também fica gravada na conexão e aparece na tela
      console.error(`Sincronização automática da conexão ${connection.id}: ${(error as Error).message}`);
    }
  }
  return done;
}

/** Confere a cada poucos minutos, enquanto o app estiver aberto; ao ligar, faz o que ficou atrasado. */
export function startAutoSync(getDb: () => Promise<Database>) {
  if (shared.finanzasAutoSync) return;
  const tick = async () => {
    const client = clientFromEnv();
    if (!client) return;
    await runDueSyncs(await getDb(), client).catch((error) => console.error('Sincronização automática:', error));
  };
  shared.finanzasAutoSync = setInterval(tick, 5 * 60_000);
  setTimeout(tick, 10_000).unref();
  shared.finanzasAutoSync.unref();
}
