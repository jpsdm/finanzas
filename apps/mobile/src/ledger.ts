import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { logoFor } from '@finanzas/core/domain/branding';
import * as s from '@finanzas/core/db/schema';
import { loadAll, type Ledger } from '@finanzas/core/features/reports';
import { getDb } from './db';

async function load() {
  const db = await getDb();
  const [ledger, connections] = await Promise.all([loadAll(db), db.select().from(s.connections)]);
  return { db, ledger, logo: (account: Ledger['accounts'][number]) => logoFor(account, connections) };
}

export type Data = Awaited<ReturnType<typeof load>>;

/** Os dados, relidos toda vez que a tela volta a aparecer. */
export function useData() {
  const [data, setData] = useState<Data>();
  const [error, setError] = useState('');
  const reload = useCallback(async () => {
    try {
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
      void reload();
    }, [reload]),
  );
  return { data, error, reload };
}
