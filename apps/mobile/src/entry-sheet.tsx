import { router } from 'expo-router';
import { ArrowRightLeft, Check, Clock, Pencil, Repeat, ThumbsUp, Trash2, Undo2 } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { formatDate, today } from '@finanzas/core/domain/dates';
import { formatBRL } from '@finanzas/core/domain/money';
import { deleteEntry, updateEntry, type EntryPatch } from '@finanzas/core/features/entries';
import { createTag } from '@finanzas/core/features/manage';
import { joinPix, pixCandidates, splitPix } from '@finanzas/core/features/pix';
import { loadPlan, moveToSalary } from '@finanzas/core/features/planning';
import { markAsTransfer, undoReconciliation, unmarkTransfer } from '@finanzas/core/features/reconciliation';
import { attempt, type Data } from './ledger';
import { EntryIcon, type Entry } from './entry-row';
import { accountOptions, CategoryList, OptionList, type Option } from './pickers';
import { askScope } from './scope';
import { color } from './theme';
import { Button, IconButton, Sheet, text } from './ui';

type Mode = 'detail' | 'category' | 'tags' | 'notes' | 'transfer' | 'pix' | 'salary';

/** Detalhe de um lançamento. Cada escolha troca o conteúdo da mesma folha: no iPhone não se empilha outra. */
export function EntrySheet({ entry, data, onClose, onChange }: { entry?: Entry; data: Data; onClose: () => void; onChange: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<Mode>('detail');
  const [notes, setNotes] = useState('');
  const [charges, setCharges] = useState<Option[]>([]);
  const [salaries, setSalaries] = useState<Option[]>([]);
  const id = entry?.id;

  useEffect(() => {
    setMode('detail');
    setNotes(entry?.notes ?? '');
  }, [id]);

  useEffect(() => {
    if (!entry) return;
    void pixCandidates(data.db).then((all) =>
      setCharges((all.get(entry.id) ?? []).map((c) => ({ id: c.id, name: `${c.description} · ${formatDate(c.date)} · ${formatBRL(c.cents)}` }))),
    );
    if (entry.type !== 'expense' || entry.paid) return setSalaries([]);
    void loadPlan(data.db, data.ledger, today()).then((plan) =>
      setSalaries(plan.salaries.filter((x) => !x.paid).slice(0, 6).map((x) => ({ id: x.id, name: `Salário de ${formatDate(x.date)}` }))),
    );
  }, [id, data]);

  if (!entry) return null;
  const { ledger, db } = data;
  const category = entry.categoryId ? ledger.categoryById.get(entry.categoryId) : undefined;
  const series = Boolean(entry.groupId || entry.recurrenceId);
  const card = ledger.accountById.get(entry.accountId)?.kind === 'card';
  const transfer = entry.type === 'transfer';
  const paidWord = entry.type === 'income' ? 'Recebido' : 'Pago';
  const tags = ledger.entryTags.filter((t) => t.entryId === entry.id).map((t) => t.tagId);
  const shares = ledger.shares.filter((x) => x.entryId === entry.id);
  const hasPix = ledger.entries.some((e) => e.pixEntryId === entry.id);

  async function run(task: () => Promise<unknown>, { close = false } = {}) {
    if (busy) return;
    setBusy(true);
    const ok = await attempt(task, (message) => Alert.alert('Não deu certo', message));
    setBusy(false);
    if (!ok) return;
    if (close) onClose();
    else setMode('detail');
    await onChange();
  }

  const change = async (patch: EntryPatch) => {
    const scope = await askScope(series);
    if (scope) await run(() => updateEntry(db, entry.id, patch, scope));
  };

  async function remove() {
    const scope = await askScope(series);
    if (!scope) return;
    Alert.alert('Excluir lançamento?', entry!.description, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Excluir', style: 'destructive', onPress: () => void run(() => deleteEntry(db, entry!.id, scope), { close: true }) },
    ]);
  }

  const detail = (label: string, value: string, onPress?: () => void) => (
    <Pressable key={label} accessibilityLabel={label} style={styles.detail} onPress={onPress}>
      <Text style={text.muted}>{label}</Text>
      <Text style={[text.body, onPress && !value && { color: color.good }]}>{value || 'Adicionar'}</Text>
    </Pressable>
  );
  const action = (label: string, icon: React.ReactNode, onPress: () => void) => (
    <View key={label} style={{ alignItems: 'center', gap: 6, width: 78 }}>
      <IconButton label={label} style={styles.action} onPress={onPress}>
        {icon}
      </IconButton>
      <Text style={[text.muted, { fontSize: 11, textAlign: 'center' }]}>{label}</Text>
    </View>
  );
  const picker = (title: string, children: React.ReactNode) => (
    <>
      <Text style={text.title}>{title}</Text>
      {children}
      <Button title="Voltar" kind="plain" onPress={() => setMode('detail')} />
    </>
  );

  return (
    <Sheet visible onClose={onClose}>
      {mode === 'category' &&
        picker('Categoria', <CategoryList data={data} type={entry.type === 'income' ? 'income' : 'expense'} selected={entry.categoryId ?? 0} onPick={(categoryId) => void change({ categoryId: categoryId || null })} />)}
      {mode === 'tags' &&
        picker(
          'Tags',
          <OptionList
            placeholder="Buscar ou criar tag"
            options={ledger.tags.map((t) => ({ id: t.id, name: t.name }))}
            selected={tags}
            onPick={(tag) => void change({ tagIds: tags.includes(tag) ? tags.filter((t) => t !== tag) : [...tags, tag] })}
            onCreate={(name) => void createTag(db, name).then((tag) => change({ tagIds: [...tags, tag] }))}
          />,
        )}
      {mode === 'notes' &&
        picker(
          'Observação',
          <>
            <TextInput accessibilityLabel="Texto da observação" style={styles.input} multiline autoFocus value={notes} onChangeText={setNotes} />
            <Button title="Salvar observação" onPress={() => void change({ notes: notes.trim() || null })} />
          </>,
        )}
      {mode === 'transfer' &&
        picker(
          'Transferência para qual conta?',
          <OptionList options={accountOptions(data).filter((o) => o.id !== entry.accountId)} selected={[]} onPick={(to) => void run(() => markAsTransfer(db, entry.id, to))} />,
        )}
      {mode === 'pix' && picker('Qual compra do cartão pagou este Pix?', <OptionList options={charges} selected={[]} onPick={(charge) => void run(() => joinPix(db, entry.id, charge), { close: true })} />)}
      {mode === 'salary' &&
        picker(
          'Pagar com qual salário?',
          <OptionList
            options={[{ id: 0, name: 'O do ciclo da data' }, ...salaries]}
            selected={[entry.salaryEntryId ?? 0]}
            onPick={(salary) => void run(() => moveToSalary(db, entry.id, salary || null))}
          />,
        )}
      {mode === 'detail' && (
        <>
          <View style={{ alignItems: 'center', gap: 8 }}>
            <Pressable accessibilityLabel="Trocar categoria" disabled={transfer} onPress={() => setMode('category')}>
              <EntryIcon entry={entry} ledger={ledger} size={76} />
              {!transfer && (
                <View style={styles.badge}>
                  <Pencil size={13} color={color.ink} />
                </View>
              )}
            </Pressable>
            <Text style={[text.title, { textAlign: 'center' }]}>{entry.description}</Text>
            <Text style={[text.big, { color: entry.type === 'income' ? color.good : color.bad }]}>
              {entry.type === 'expense' ? '-' : ''}
              {formatBRL(entry.amountCents)}
            </Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {!card && (
                <View style={styles.tag}>
                  {entry.paid ? <Check size={15} color={color.good} /> : <Clock size={15} color={color.warn} />}
                  <Text style={text.muted}>{entry.paid ? paidWord : 'Previsto'}</Text>
                </View>
              )}
              {series && (
                <View style={styles.tag}>
                  <Repeat size={15} color={color.muted} />
                  <Text style={text.muted}>{entry.recurrenceId ? 'Fixo' : `Parcela ${entry.installmentNumber ?? ''}/${entry.installmentTotal ?? ''}`}</Text>
                </View>
              )}
            </View>
          </View>
          <View style={styles.actions}>
            {!card &&
              action(entry.paid ? 'Desfazer pago' : `Marcar ${paidWord.toLowerCase()}`, entry.paid ? <Undo2 color={color.muted} /> : <ThumbsUp color={color.good} />, () =>
                void run(() => updateEntry(db, entry.id, { paid: !entry.paid }, 'one')),
              )}
            {action('Excluir', <Trash2 color={color.muted} />, () => void remove())}
            {action('Editar', <Pencil color={color.muted} />, () => {
              onClose();
              router.push({ pathname: '/lancamento', params: { id: entry.id } });
            })}
            {transfer
              ? action('Não é transferência', <ArrowRightLeft color={color.muted} />, () => void run(() => unmarkTransfer(db, entry.id)))
              : entry.type === 'expense' && !card && action('Virar transferência', <ArrowRightLeft color={color.muted} />, () => setMode('transfer'))}
          </View>
          <View style={styles.details}>
            {detail('Data', formatDate(entry.date))}
            {detail('Conta', ledger.accountById.get(entry.accountId)?.name ?? '')}
            {detail('Categoria', category?.name ?? (transfer ? 'Transferência' : 'Sem categoria'), transfer ? undefined : () => setMode('category'))}
            {detail('Tags', ledger.tags.filter((t) => tags.includes(t.id)).map((t) => t.name).join(', '), () => setMode('tags'))}
            {detail('Observação', entry.notes ?? '', () => setMode('notes'))}
            {shares.length > 0 && detail('A receber de outros', formatBRL(shares.reduce((sum, x) => sum + x.amountCents - x.forgivenCents, 0)))}
            {entry.invoiceMonth && detail('Fatura', entry.invoiceMonth.split('-').reverse().join('/'))}
          </View>
          {ledger.reconciled.has(entry.id) && <Button title="Desfazer conciliação" kind="plain" onPress={() => void run(() => undoReconciliation(db, entry.id))} />}
          {charges.length > 0 && <Button title="Juntar com a compra do cartão (Pix no crédito)" kind="plain" onPress={() => setMode('pix')} />}
          {hasPix && <Button title="Separar o Pix desta compra" kind="plain" onPress={() => void run(() => splitPix(db, entry.id))} />}
          {salaries.length > 0 && <Button title="Pagar com outro salário" kind="plain" onPress={() => setMode('salary')} />}
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  badge: { position: 'absolute', right: -4, bottom: -2, padding: 6, borderRadius: 14, backgroundColor: color.raised },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 20, backgroundColor: color.raised },
  actions: { flexDirection: 'row', justifyContent: 'center', gap: 8, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: color.line },
  action: { width: 56, height: 56, borderRadius: 28, backgroundColor: color.inset, alignItems: 'center', justifyContent: 'center' },
  details: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 12 },
  detail: { width: '50%', gap: 2, paddingRight: 8 },
  input: { borderWidth: 1, borderColor: color.line, borderRadius: 12, padding: 14, minHeight: 90, color: color.ink, textAlignVertical: 'top' },
});
