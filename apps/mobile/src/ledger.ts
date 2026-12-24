import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppState } from 'react-native';
import { logoFor } from '@finanzas/core/domain/branding';
import * as s from '@finanzas/core/db/schema';
import { runDueSyncs } from '@finanzas/core/features/auto-sync';
import { materializeRecurrences } from '@finanzas/core/features/entries';
import { loadAll, type Ledger } from '@finanzas/core/features/reports';
import { getDb } from './db';
import { changed, subscribe } from './ledger-events';
import { saveSnapshot } from './snapshot';
import { classifier, pluggyFrom, readSecrets } from './secrets';

async function load() {
  const db = await getDb();
  const [ledger, connections] = await Promise.all([loadAll(db), db.select().from(s.connections)]);
  saveSnapshot(ledger);
  return { db, ledger, connections, logo: (account: Ledger['accounts'][number]) => logoFor(account, connections) };
}

export type Data = Awaited<ReturnType<typeof load>>;

let started: Promise<void> | undefined;

let syncing = false;

/** Com as chaves no celular, o que venceu de sincronizar com o banco. */
async function syncBanks() {
  const client = pluggyFrom(await readSecrets());
  if (!client || syncing) return;
  syncing = true;
  try {
    const done = await runDueSyncs(await getDb(), client, Date.now(), await classifier());
    if (done) changed();
  } finally {
    syncing = false;
  }
}

// voltar do segundo plano também conta como abrir
AppState.addEventListener('change', (state) => {
  if (state === 'active' && started) void started.then(syncBanks);
});

/** Uma vez por abertura: contas fixas em dia e bancos vencidos. */
const startup = () =>
  (started ??= (async () => {
    const db = await getDb();
    await materializeRecurrences(db);
    // o banco não pode segurar a abertura do app
    void syncBanks();
  })().catch((error: Error) => console.error(`finanzas: ao abrir: ${error.message}`)));

/** Os dados, relidos toda vez que a tela volta a aparecer. */
export function useData() {
  const [data, setData] = useState<Data>();
  const [error, setError] = useState('');
  const reload = useCallback(async () => {
    try {
      await startup();
      setData(await load());
      setError('');
      // o teste de ponta a ponta procura esta linha
      console.log('finanzas: banco pronto');
    } catch (cause) {
      console.error(`finanzas: falhou ao abrir o banco: ${(cause as Error).message}`);
      setError((cause as Error).message);
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      const listener = () => void reload();
      const stop = subscribe(listener);
      void reload();
      return stop;
    }, [reload]),
  );
  return { data, error, reload };
}

/** Roda uma ação e mostra o erro, se houver. Devolve se deu certo. */
export async function attempt(task: () => Promise<unknown>, onError: (message: string) => void) {
  try {
    await task();
    return true;
  } catch (cause) {
    const error = cause as Error & { cause?: { message?: string } };
    onError(/UNIQUE/i.test(error.message + (error.cause?.message ?? '')) ? 'Já existe um registro com esse nome' : error.message);
    return false;
  }
}
