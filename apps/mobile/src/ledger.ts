import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { loadAll, type Ledger } from '@finanzas/core/features/reports';
import { getDb } from './db';

/** Os dados, relidos toda vez que a tela volta a aparecer. */
export function useLedger() {
  const [ledger, setLedger] = useState<Ledger>();
  const [error, setError] = useState('');
  const reload = useCallback(async () => {
    try {
      setLedger(await loadAll(await getDb()));
      setError('');
      // o teste de subida do CI procura esta linha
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
  return { ledger, error, reload };
}
