import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { monthOf, today } from '@finanzas/core/domain/dates';
import { formatBRL } from '@finanzas/core/domain/money';
import { loadAll, monthTotals } from '@finanzas/core/features/reports';
import { getDb } from '../src/db';

export default function Overview() {
  const [text, setText] = useState('Abrindo o banco…');

  useEffect(() => {
    (async () => {
      const ledger = await loadAll(await getDb());
      const month = monthTotals(ledger, monthOf(today()));
      setText(`Receitas ${formatBRL(month.income)}\nDespesas ${formatBRL(month.expense)}`);
      // o teste de subida do CI procura esta linha
      console.log('finanzas: banco pronto');
    })().catch((error: Error) => {
      console.error(`finanzas: falhou ao abrir o banco: ${error.message}`);
      setText(`Não foi possível abrir o banco: ${error.message}`);
    });
  }, []);

  return (
    <View style={styles.screen}>
      <Text style={styles.text}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  text: { fontSize: 18, textAlign: 'center' },
});
