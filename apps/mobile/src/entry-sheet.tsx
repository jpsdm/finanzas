import { router } from 'expo-router';
import { Check, Clock, Pencil, Repeat, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { formatDate } from '@finanzas/core/domain/dates';
import { formatBRL } from '@finanzas/core/domain/money';
import { deleteEntry, updateEntry } from '@finanzas/core/features/entries';
import type { Data } from './ledger';
import { EntryIcon, type Entry } from './entry-row';
import { askScope } from './scope';
import { color } from './theme';
import { IconButton, Sheet, text } from './ui';

/** Detalhe de um lançamento, com as ações rápidas. */
export function EntrySheet({ entry, data, onClose, onChange }: { entry?: Entry; data: Data; onClose: () => void; onChange: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  if (!entry) return null;
  const { ledger, db } = data;
  const category = entry.categoryId ? ledger.categoryById.get(entry.categoryId) : undefined;
  const series = Boolean(entry.groupId || entry.recurrenceId);
  const paidWord = entry.type === 'income' ? 'Recebido' : 'Pago';

  async function run(task: () => Promise<unknown>) {
    setBusy(true);
    try {
      await task();
      onClose();
      await onChange();
    } catch (cause) {
      Alert.alert('Não deu certo', (cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    const scope = await askScope(series);
    if (!scope) return;
    Alert.alert('Excluir lançamento?', entry!.description, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Excluir', style: 'destructive', onPress: () => void run(() => deleteEntry(db, entry!.id, scope)) },
    ]);
  }

  const detail = (label: string, value: string) => (
    <View style={styles.detail}>
      <Text style={text.muted}>{label}</Text>
      <Text style={text.body}>{value}</Text>
    </View>
  );

  return (
    <Sheet visible onClose={onClose}>
      <View style={{ alignItems: 'center', gap: 8 }}>
        <EntryIcon entry={entry} ledger={ledger} size={76} />
        <Text style={text.title}>{entry.description}</Text>
        <Text style={[text.big, { color: entry.type === 'income' ? color.good : color.bad }]}>
          {entry.type === 'expense' ? '-' : ''}
          {formatBRL(entry.amountCents)}
        </Text>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={styles.tag}>
            {entry.paid ? <Check size={15} color={color.good} /> : <Clock size={15} color={color.warn} />}
            <Text style={text.muted}>{entry.paid ? paidWord : 'Previsto'}</Text>
          </View>
          {series && (
            <View style={styles.tag}>
              <Repeat size={15} color={color.muted} />
              <Text style={text.muted}>{entry.recurrenceId ? 'Fixo' : `Parcela ${entry.installmentNumber ?? ''}`}</Text>
            </View>
          )}
        </View>
      </View>
      <View style={styles.actions}>
        <IconButton
          label={entry.paid ? 'Marcar como previsto' : `Marcar como ${paidWord.toLowerCase()}`}
          style={styles.action}
          onPress={() => !busy && void run(() => updateEntry(db, entry.id, { paid: !entry.paid }, 'one'))}
        >
          {entry.paid ? <Clock color={color.muted} /> : <Check color={color.good} />}
        </IconButton>
        <IconButton label="Excluir" style={styles.action} onPress={() => !busy && void remove()}>
          <Trash2 color={color.muted} />
        </IconButton>
        <IconButton
          label="Editar"
          style={styles.action}
          onPress={() => {
            onClose();
            router.push({ pathname: '/lancamento', params: { id: entry.id } });
          }}
        >
          <Pencil color={color.muted} />
        </IconButton>
      </View>
      <View style={styles.details}>
        {detail('Data', formatDate(entry.date))}
        {detail('Conta', ledger.accountById.get(entry.accountId)?.name ?? '')}
        {detail('Categoria', category?.name ?? (entry.type === 'transfer' ? 'Transferência' : 'Sem categoria'))}
        {entry.notes ? detail('Observação', entry.notes) : null}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  tag: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 20, backgroundColor: color.raised },
  actions: { flexDirection: 'row', justifyContent: 'center', gap: 24, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: color.line },
  action: { width: 58, height: 58, borderRadius: 29, backgroundColor: color.inset, alignItems: 'center', justifyContent: 'center' },
  details: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 12 },
  detail: { width: '50%', gap: 2 },
});
