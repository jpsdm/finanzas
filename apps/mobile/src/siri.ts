/** A ponte com a Siri: lança o que ela anotou. O saldo que ela fala vem de snapshot.ts. */
import * as AppIntents from 'expo-app-intents';
import { Alert, AppState } from 'react-native';
import { fromVoice, addEntry } from '@finanzas/core/features/agent';
import { getDb, getSyncDb } from './db';
import { changed } from './ledger-events';
import { classifier } from './secrets';

let running: Promise<void> = Promise.resolve();

async function drain() {
  const pending = await AppIntents.getPendingInvocationsAsync();
  if (!pending.length) return;
  const sync = await getSyncDb();
  // `sync_`: só deste aparelho. Se a retirada da fila falhar, o pedido não é lançado duas vezes
  await sync.query('CREATE TABLE IF NOT EXISTS sync_siri (id TEXT PRIMARY KEY)');
  let saved = false;
  for (const invocation of pending) {
    try {
      const [done] = await sync.query('SELECT 1 FROM sync_siri WHERE id = ?', [invocation.id]);
      const entry = done ? null : fromVoice(invocation.name, invocation.params, invocation.createdAt);
      if (entry) {
        await addEntry(await getDb(), entry, { classify: await classifier(), guess: true });
        await sync.query('INSERT INTO sync_siri VALUES (?)', [invocation.id]);
        saved = true;
      }
      await AppIntents.removePendingInvocationAsync(invocation.id);
    } catch (error) {
      // fica na fila para a próxima abertura
      Alert.alert('Não consegui lançar o que a Siri anotou', (error as Error).message);
    }
  }
  if (saved) changed();
}

/** Descarta o que a Siri anotou e ainda não foi lançado. */
export async function discardSiriQueue() {
  if (!AppIntents.isAvailable()) return;
  await running;
  for (const invocation of await AppIntents.getPendingInvocationsAsync()) await AppIntents.removePendingInvocationAsync(invocation.id);
}

/** Ao abrir, ao voltar para o app e quando a Siri anota com ele aberto. Um de cada vez. */
export function watchSiri() {
  if (!AppIntents.isAvailable()) return () => {};
  const run = () => (running = running.then(drain).catch((error) => console.warn('finanzas: fila da Siri', error)));
  void run();
  const intents = AppIntents.addAppIntentListener(() => void run());
  const state = AppState.addEventListener('change', (next) => next === 'active' && void run());
  return () => {
    intents.remove();
    state.remove();
  };
}
