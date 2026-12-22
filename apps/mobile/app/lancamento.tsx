import DateTimePicker from '@react-native-community/datetimepicker';
import { router, useLocalSearchParams } from 'expo-router';
import { useState, useEffect } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { formatDate, today } from '@finanzas/core/domain/dates';
import { formatAmount, maskAmount, parseBRL } from '@finanzas/core/domain/money';
import { createEntry, deleteEntry, updateEntry, type Scope } from '@finanzas/core/features/entries';
import type { Ledger } from '@finanzas/core/features/reports';
import { getDb } from '../src/db';
import { useLedger } from '../src/ledger';
import { color } from '../src/theme';
import { Button, text } from '../src/ui';

export default function EntryScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { ledger, error } = useLedger();
  if (!ledger) return <Text style={[text.muted, { padding: 16 }]}>{error || 'Abrindo…'}</Text>;
  return <Form ledger={ledger} entry={ledger.entries.find((e) => e.id === Number(id))} />;
}

/** Parcela ou conta fixa: pergunta até onde a mudança vai. */
const askScope = (series: boolean) =>
  new Promise<Scope | null>((resolve) => {
    if (!series) return resolve('one');
    Alert.alert(
      'Aplicar em quais?',
      undefined,
      [
        { text: 'Só esta', onPress: () => resolve('one') },
        { text: 'Esta e as próximas', onPress: () => resolve('following') },
        { text: 'Todas', onPress: () => resolve('all') },
      ],
      { cancelable: true, onDismiss: () => resolve(null) },
    );
  });

function Chips({ options, value, onChange }: { options: { id: number; name: string }[]; value: number; onChange: (id: number) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
      {options.map((o) => (
        <Pressable key={o.id} onPress={() => onChange(o.id)} style={[styles.chip, o.id === value && styles.chipOn]}>
          <Text style={text.body}>{o.name}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

function Form({ ledger, entry }: { ledger: Ledger; entry?: Ledger['entries'][number] }) {
  const accounts = ledger.accounts.filter((a) => !a.archived || a.id === entry?.accountId);
  const [type, setType] = useState(entry?.type ?? 'expense');
  const [description, setDescription] = useState(entry?.description ?? '');
  const [amount, setAmount] = useState(entry ? formatAmount(entry.amountCents) : '');
  const [date, setDate] = useState(entry?.date ?? today());
  const [accountId, setAccountId] = useState(entry?.accountId ?? accounts[0]?.id ?? 0);
  const [categoryId, setCategoryId] = useState(entry?.categoryId ?? 0);
  const [paid, setPaid] = useState(entry?.paid ?? false);
  const [installments, setInstallments] = useState('1');
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const series = Boolean(entry?.groupId || entry?.recurrenceId);
  const categories = [{ id: 0, name: 'Sem categoria' }, ...ledger.categories.filter((c) => c.type === type && !c.archived)];

  useEffect(() => {
    // trocou despesa/receita: a categoria do outro tipo não serve
    if (!entry) setCategoryId(0);
  }, [type, entry]);

  async function run(task: () => Promise<unknown>) {
    setBusy(true);
    try {
      await task();
      router.back();
    } catch (cause) {
      Alert.alert('Não deu certo', (cause as Error).message);
      setBusy(false);
    }
  }

  async function save() {
    const amountCents = parseBRL(amount);
    if (!description.trim() || !(amountCents > 0)) return Alert.alert('Faltou preencher', 'Informe a descrição e um valor maior que zero.');
    if (!accountId) return Alert.alert('Sem conta', 'Sincronize com o computador para trazer as suas contas.');
    if (!entry) {
      return run(async () =>
        createEntry(await getDb(), {
          type: type as 'expense' | 'income',
          description: description.trim(),
          amountCents,
          date,
          accountId,
          categoryId: categoryId || null,
          paid,
          installments: Number(installments) || 1,
        }),
      );
    }
    const scope = await askScope(series);
    if (!scope) return;
    // só o que mudou: assim a sincronização não sobrescreve no computador o que você não tocou
    const next = { description: description.trim(), amountCents, date, accountId, paid, categoryId: categoryId || null };
    const patch = Object.fromEntries(Object.entries(next).filter(([key, value]) => entry[key as keyof typeof next] !== value));
    return run(async () => updateEntry(await getDb(), entry.id, patch, scope));
  }

  async function remove() {
    const scope = await askScope(series);
    if (!scope) return;
    Alert.alert('Excluir lançamento?', description, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Excluir', style: 'destructive', onPress: () => void run(async () => deleteEntry(await getDb(), entry!.id, scope)) },
    ]);
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }} keyboardShouldPersistTaps="handled">
      {!entry && (
        <Chips
          options={[{ id: 1, name: 'Despesa' }, { id: 2, name: 'Receita' }]}
          value={type === 'income' ? 2 : 1}
          onChange={(n) => setType(n === 2 ? 'income' : 'expense')}
        />
      )}
      <TextInput style={styles.field} placeholder="Descrição" placeholderTextColor={color.muted} value={description} onChangeText={setDescription} />
      <TextInput
        style={styles.field}
        placeholder="0,00"
        placeholderTextColor={color.muted}
        keyboardType="number-pad"
        value={amount}
        onChangeText={(next) => setAmount(maskAmount(next, next.length < amount.length))}
      />
      <Pressable style={styles.field} onPress={() => setPicking(!picking)}>
        <Text style={text.body}>{formatDate(date)}</Text>
      </Pressable>
      {picking && (
        <DateTimePicker
          value={new Date(`${date}T12:00:00`)}
          mode="date"
          themeVariant="dark"
          display={Platform.OS === 'ios' ? 'inline' : 'default'}
          onChange={(event, picked) => {
            if (Platform.OS !== 'ios') setPicking(false);
            if (event.type === 'set' && picked) {
              setDate(`${picked.getFullYear()}-${String(picked.getMonth() + 1).padStart(2, '0')}-${String(picked.getDate()).padStart(2, '0')}`);
            }
          }}
        />
      )}
      <Text style={text.muted}>Conta</Text>
      <Chips options={accounts} value={accountId} onChange={setAccountId} />
      {type !== 'transfer' && (
        <>
          <Text style={text.muted}>Categoria</Text>
          <Chips options={categories} value={categoryId} onChange={setCategoryId} />
        </>
      )}
      {!entry && (
        <>
          <Text style={text.muted}>Parcelas</Text>
          <TextInput style={styles.field} keyboardType="number-pad" value={installments} onChangeText={setInstallments} />
        </>
      )}
      <View style={styles.paid}>
        <Text style={text.body}>{type === 'income' ? 'Recebido' : 'Pago'}</Text>
        <Switch value={paid} onValueChange={setPaid} trackColor={{ true: color.accent }} />
      </View>
      <Button title={busy ? 'Salvando…' : 'Salvar'} disabled={busy} onPress={() => void save()} />
      {entry && <Button title="Excluir" kind="danger" disabled={busy} onPress={() => void remove()} />}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  field: { borderWidth: 1, borderColor: color.line, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 13, color: color.ink, fontSize: 15 },
  chip: { borderWidth: 1, borderColor: color.line, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8 },
  chipOn: { borderColor: color.accent, backgroundColor: color.accentSoft },
  paid: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
