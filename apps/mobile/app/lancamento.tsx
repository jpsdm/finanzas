import DateTimePicker from '@react-native-community/datetimepicker';
import { router, useLocalSearchParams } from 'expo-router';
import { Calendar, Check, ChevronDown, ChevronUp, Clock, Delete, Layers, Pencil, ThumbsUp, X } from 'lucide-react-native';
import { useState, type ReactNode } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatDate, today } from '@finanzas/core/domain/dates';
import { formatAmount } from '@finanzas/core/domain/money';
import { createEntry, updateEntry } from '@finanzas/core/features/entries';
import { CategoryIcon } from '../src/category-icon';
import { useData, type Data } from '../src/ledger';
import { askScope } from '../src/scope';
import { color } from '../src/theme';
import { BankBadge, IconButton, Sheet, text } from '../src/ui';

export default function EntryScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { data, error } = useData();
  if (!data) return <Text style={[text.muted, { padding: 18 }]}>{error || 'Abrindo…'}</Text>;
  return <Form data={data} entry={data.ledger.entries.find((e) => e.id === Number(id))} />;
}

const Field = ({ label, children, onPress }: { label: string; children: ReactNode; onPress?: () => void }) => (
  <Pressable accessibilityLabel={label} onPress={onPress} style={styles.field}>
    <Text style={text.body}>{label}</Text>
    <View style={styles.value}>{children}</View>
  </Pressable>
);

function Keypad({ cents, onChange, onDone }: { cents: number; onChange: (cents: number) => void; onDone: () => void }) {
  const key = (label: string, onPress: () => void, children: ReactNode, plain = false) => (
    <Pressable key={label} accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.key, !plain && styles.keyRing, pressed && { opacity: 0.5 }]}>
      {children}
    </Pressable>
  );
  const digit = (n: number) =>
    key(`Tecla ${n}`, () => cents < 1e10 && onChange(cents * 10 + n), <Text style={styles.digit}>{n}</Text>);
  return (
    <View style={styles.keypad}>
      {[[1, 2, 3], [4, 5, 6], [7, 8, 9]].map((row) => (
        <View key={row[0]} style={styles.keys}>
          {row.map(digit)}
        </View>
      ))}
      <View style={styles.keys}>
        <View style={styles.key} />
        {digit(0)}
        {key('Apagar', () => onChange(Math.floor(cents / 10)), <Delete color={color.muted} />, true)}
      </View>
      <Pressable accessibilityLabel="Pronto" onPress={onDone} style={styles.hide}>
        <ChevronDown color={color.muted} />
      </Pressable>
    </View>
  );
}

function Form({ data, entry }: { data: Data; entry?: Data['ledger']['entries'][number] }) {
  const { ledger, db, logo } = data;
  const { top, bottom } = useSafeAreaInsets();
  const accounts = ledger.accounts.filter((a) => !a.archived || a.id === entry?.accountId);
  const [type, setType] = useState(entry?.type ?? 'expense');
  const [description, setDescription] = useState(entry?.description ?? '');
  const [cents, setCents] = useState(entry?.amountCents ?? 0);
  const [date, setDate] = useState(entry?.date ?? today());
  const [accountId, setAccountId] = useState(entry?.accountId ?? accounts[0]?.id ?? 0);
  const [categoryId, setCategoryId] = useState(entry?.categoryId ?? 0);
  const [paid, setPaid] = useState(entry?.paid ?? false);
  const [installments, setInstallments] = useState('1');
  const [keypad, setKeypad] = useState(!entry);
  const [more, setMore] = useState(false);
  const [picking, setPicking] = useState<'date' | 'account' | 'category'>();
  const [busy, setBusy] = useState(false);
  const series = Boolean(entry?.groupId || entry?.recurrenceId);
  const categories = ledger.categories.filter((c) => c.type === type && !c.archived);
  const category = categories.find((c) => c.id === categoryId);
  const account = accounts.find((a) => a.id === accountId);
  const income = type === 'income';
  const status = income ? (paid ? 'Recebido' : 'Receita prevista') : paid ? 'Pago' : 'Despesa prevista';

  async function save() {
    if (busy) return;
    if (!description.trim() || !(cents > 0)) return Alert.alert('Faltou preencher', 'Informe a descrição e um valor maior que zero.');
    if (!accountId) return Alert.alert('Sem conta', 'Sincronize com o computador para trazer as suas contas.');
    let task: () => Promise<unknown>;
    if (!entry) {
      task = () =>
        createEntry(db, {
          type: type as 'expense' | 'income',
          description: description.trim(),
          amountCents: cents,
          date,
          accountId,
          categoryId: categoryId || null,
          paid,
          installments: Number(installments) || 1,
        });
    } else {
      const scope = await askScope(series);
      if (!scope) return;
      // só o que mudou: assim a sincronização não sobrescreve no computador o que você não tocou
      const next = { description: description.trim(), amountCents: cents, date, accountId, paid, categoryId: categoryId || null };
      const patch = Object.fromEntries(Object.entries(next).filter(([key, value]) => entry[key as keyof typeof next] !== value));
      task = () => updateEntry(db, entry.id, patch, scope);
    }
    setBusy(true);
    try {
      await task();
      router.back();
    } catch (cause) {
      Alert.alert('Não deu certo', (cause as Error).message);
      setBusy(false);
    }
  }

  const tab = (value: 'expense' | 'income', label: string) => (
    <Pressable key={value} accessibilityLabel={label} style={styles.tab} onPress={() => (setType(value), setCategoryId(0))}>
      <Text style={[text.body, type === value && { fontWeight: '700' }]}>{label}</Text>
      {type === value && <View style={styles.mark} />}
    </Pressable>
  );

  return (
    <View style={{ flex: 1, backgroundColor: color.panel }}>
      <View style={[styles.head, { paddingTop: top + 8, backgroundColor: income ? color.incomeHead : type === 'transfer' ? color.raised : color.expenseHead }]}>
        <View style={styles.tabs}>
          <IconButton label="Fechar" onPress={() => router.back()}>
            <X color={color.ink} />
          </IconButton>
          {entry ? <Text style={[text.title, styles.tab, { textAlign: 'center' }]}>{type === 'transfer' ? 'Transferência' : status}</Text> : [tab('expense', 'Despesa'), tab('income', 'Receita')]}
          <View style={{ width: 36 }} />
        </View>
        <View style={styles.amountRow}>
          <IconButton label={paid ? 'Marcar como previsto' : 'Marcar como pago'} style={styles.status} onPress={() => setPaid(!paid)}>
            {paid ? <ThumbsUp color="#fff" /> : <Clock color="#fff" />}
          </IconButton>
          <Pressable accessibilityLabel="Valor" style={{ flex: 1 }} onPress={() => setKeypad(true)}>
            <Text style={styles.amount} numberOfLines={1} adjustsFontSizeToFit>
              {formatAmount(cents)}
            </Text>
          </Pressable>
        </View>
      </View>

      <ScrollView keyboardShouldPersistTaps="handled">
        <View style={styles.field}>
          <Text style={text.body}>Descrição</Text>
          <View style={styles.value}>
            <Pencil size={20} color={color.muted} />
            <TextInput
              accessibilityLabel="Texto da descrição"
              style={styles.input}
              placeholder="Adicione a descrição"
              placeholderTextColor={color.muted}
              value={description}
              onChangeText={setDescription}
              onFocus={() => setKeypad(false)}
            />
          </View>
        </View>
        {type !== 'transfer' && (
          <Field label="Categoria" onPress={() => setPicking('category')}>
            <CategoryIcon name={category?.name} icon={category?.icon} color={category?.color} size={34} />
            <Text style={text.muted}>{category?.name ?? 'Sem categoria'}</Text>
          </Field>
        )}
        <Field label={income ? 'Recebido em' : 'Pago com'} onPress={() => setPicking('account')}>
          {account && <BankBadge {...logo(account)} size={34} />}
          <Text style={text.muted}>{account?.name ?? 'Escolha a conta'}</Text>
        </Field>
        <Field label="Data" onPress={() => setPicking('date')}>
          <Calendar size={20} color={color.muted} />
          <Text style={text.muted}>{formatDate(date)}</Text>
        </Field>
        {!entry && (
          <>
            <Pressable style={styles.more} onPress={() => setMore(!more)}>
              <Text style={text.body}>Mais opções</Text>
              {more ? <ChevronUp color={color.ink} /> : <ChevronDown color={color.ink} />}
            </Pressable>
            {more && (
              <View style={styles.field}>
                <Text style={text.body}>Parcelas</Text>
                <View style={styles.value}>
                  <Layers size={20} color={color.muted} />
                  <TextInput accessibilityLabel="Parcelas" style={styles.input} keyboardType="number-pad" value={installments} onChangeText={setInstallments} onFocus={() => setKeypad(false)} />
                </View>
              </View>
            )}
          </>
        )}
      </ScrollView>

      {keypad && <Keypad cents={cents} onChange={setCents} onDone={() => setKeypad(false)} />}
      <View style={{ alignItems: 'center', paddingTop: 8, paddingBottom: bottom + 12 }}>
        <Pressable accessibilityLabel="Salvar" disabled={busy} onPress={() => void save()} style={[styles.save, busy && { opacity: 0.5 }]}>
          <Check color="#fff" size={34} />
        </Pressable>
      </View>

      {picking === 'date' && (
        <DateTimePicker
          value={new Date(`${date}T12:00:00`)}
          mode="date"
          themeVariant="dark"
          display={Platform.OS === 'ios' ? 'inline' : 'default'}
          onChange={(event, picked) => {
            setPicking(undefined);
            if (event.type === 'set' && picked) {
              setDate(`${picked.getFullYear()}-${String(picked.getMonth() + 1).padStart(2, '0')}-${String(picked.getDate()).padStart(2, '0')}`);
            }
          }}
        />
      )}
      <Sheet visible={picking === 'account' || picking === 'category'} onClose={() => setPicking(undefined)}>
        <Text style={text.title}>{picking === 'account' ? 'Conta' : 'Categoria'}</Text>
        <ScrollView>
          {picking === 'account'
            ? accounts.map((a) => (
                <Pressable key={a.id} style={styles.option} onPress={() => (setAccountId(a.id), setPicking(undefined))}>
                  <BankBadge {...logo(a)} size={34} />
                  <Text style={text.body}>{a.name}</Text>
                </Pressable>
              ))
            : [{ id: 0, name: 'Sem categoria', icon: null, color: undefined }, ...categories].map((c) => (
                <Pressable key={c.id} style={styles.option} onPress={() => (setCategoryId(c.id), setPicking(undefined))}>
                  <CategoryIcon name={c.name} icon={c.icon} color={c.color} />
                  <Text style={text.body}>{c.name}</Text>
                </Pressable>
              ))}
        </ScrollView>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { paddingHorizontal: 18, paddingBottom: 18, gap: 18 },
  tabs: { flexDirection: 'row', alignItems: 'center' },
  tab: { flex: 1, alignItems: 'center', gap: 6 },
  mark: { width: 14, height: 5, borderRadius: 3, backgroundColor: color.ink },
  amountRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  status: { width: 62, height: 62, borderRadius: 31, borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)', alignItems: 'center', justifyContent: 'center' },
  amount: { color: '#fff', fontSize: 48, fontWeight: '700', textAlign: 'right', fontVariant: ['tabular-nums'] },
  field: { paddingHorizontal: 22, paddingVertical: 14, gap: 10, borderBottomWidth: 1, borderBottomColor: color.line },
  value: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 34 },
  input: { flex: 1, color: color.ink, fontSize: 15, padding: 0 },
  more: { flexDirection: 'row', justifyContent: 'center', gap: 8, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: color.line },
  keypad: { backgroundColor: color.canvas, paddingTop: 10, gap: 8, borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  keys: { flexDirection: 'row', justifyContent: 'center', gap: 28 },
  key: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
  keyRing: { borderWidth: 1, borderColor: color.line },
  digit: { color: color.ink, fontSize: 26 },
  hide: { alignItems: 'center', paddingVertical: 2 },
  save: { width: 72, height: 72, borderRadius: 36, backgroundColor: color.accent, alignItems: 'center', justifyContent: 'center' },
  option: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 11 },
});
