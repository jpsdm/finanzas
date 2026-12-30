import { router, useLocalSearchParams } from 'expo-router';
import { Calendar, Check, ChevronDown, ChevronUp, Clock, Delete, ThumbsUp, X } from 'lucide-react-native';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, KeyboardAvoidingView, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { addMonths, formatDate, monthOf, today } from '@finanzas/core/domain/dates';
import { planSplit, splitDraft } from '@finanzas/core/domain/rules';
import { describeParts, formatAmount, formatBRL, maskAmount, parseBRL, splitCents } from '@finanzas/core/domain/money';
import { createTag, forgetPerson, saveEntry, type SplitPerson } from '@finanzas/core/features/manage';
import { peopleList } from '@finanzas/core/features/reports';
import { aiSettings } from '@finanzas/core/features/settings';
import { suggestCategory } from '@finanzas/core/features/suggest';
import { CategoryIcon } from '../src/category-icon';
import { DateField } from '../src/form-screen';
import { capital, monthName } from '../src/format';
import { attempt, useData, type Data } from '../src/ledger';
import { accountOptions, CategoryList, OptionList } from '../src/pickers';
import { askScope } from '../src/scope';
import { classifier } from '../src/secrets';
import { color } from '../src/theme';
import { BankBadge, Button, Chips, IconButton, Sheet, text } from '../src/ui';

export default function EntryScreen() {
  const { id, type } = useLocalSearchParams<{ id?: string; type?: string }>();
  const { data, error } = useData();
  const [people, setPeople] = useState<{ id: number; name: string; hidden: boolean }[]>();
  useEffect(() => {
    if (data) void peopleList(data.db).then(setPeople);
  }, [data]);
  if (!data || !people) return <Text style={[text.muted, { padding: 18 }]}>{error || 'Abrindo…'}</Text>;
  // com um lançamento já aberto, o link do widget só troca o parâmetro: a chave recomeça o formulário
  return <Form key={`${id}:${type}`} onForgot={() => void peopleList(data.db).then(setPeople)} data={data} people={people} initialType={type === 'income' ? 'income' : 'expense'} entry={data.ledger.entries.find((e) => e.id === Number(id))} />;
}

const Field = ({ label, children, onPress }: { label: string; children: ReactNode; onPress?: () => void }) => (
  <Pressable accessibilityLabel={label} onPress={onPress} style={styles.field}>
    <Text style={text.body}>{label}</Text>
    <View style={styles.value}>{children}</View>
  </Pressable>
);

/** Teclas grandes, do tamanho do polegar. */
function Keypad({ cents, onChange, onDone }: { cents: number; onChange: (cents: number) => void; onDone: () => void }) {
  const { width, height } = useWindowDimensions();
  const { bottom } = useSafeAreaInsets();
  const size = Math.min(width * 0.24, height * 0.105);
  const key = (label: string, onPress: () => void, children: ReactNode, style?: object) => (
    <Pressable
      key={label}
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center' }, style, pressed && { opacity: 0.5 }]}
    >
      {children}
    </Pressable>
  );
  const digit = (n: number) =>
    key(`Tecla ${n}`, () => cents < 1e10 && onChange(cents * 10 + n), <Text style={{ color: color.ink, fontSize: size * 0.42 }}>{n}</Text>, styles.ring);
  return (
    <View style={[styles.keypad, { paddingBottom: bottom + 14 }]}>
      {[[1, 2, 3], [4, 5, 6], [7, 8, 9]].map((row) => (
        <View key={row[0]} style={styles.keys}>
          {row.map(digit)}
        </View>
      ))}
      <View style={styles.keys}>
        {key('Limpar', () => onChange(0), <Text style={text.muted}>Limpar</Text>)}
        {digit(0)}
        {key('Apagar', () => onChange(Math.floor(cents / 10)), <Delete color={color.muted} size={size * 0.4} />)}
      </View>
      <View style={{ alignItems: 'center' }}>{key('Pronto', onDone, <Check color="#fff" size={size * 0.45} />, { backgroundColor: color.accent })}</View>
    </View>
  );
}

type Mode = 'once' | 'installments' | 'repeat';

function Form({ data, entry, people, initialType, onForgot }: { data: Data; entry?: Data['ledger']['entries'][number]; people: { id: number; name: string; hidden: boolean }[]; initialType: 'expense' | 'income'; onForgot: () => void }) {
  const { ledger, db, logo } = data;
  const { top, bottom } = useSafeAreaInsets();
  // no iPhone o modal já fecha arrastando para baixo; no Android o gesto é nosso
  const [drag] = useState(() =>
    Platform.OS === 'android'
      ? PanResponder.create({
          onMoveShouldSetPanResponderCapture: (_, g) => g.dy > 12 && g.dy > Math.abs(g.dx),
          onPanResponderRelease: (_, g) => {
            if (g.dy > 60) router.back();
          },
        }).panHandlers
      : {},
  );
  const accounts = ledger.accounts.filter((a) => !a.archived || a.id === entry?.accountId);
  const firstAccount = accounts[0]?.id ?? 0;
  const [type, setType] = useState(entry?.type ?? initialType);
  const [description, setDescription] = useState(entry?.description ?? '');
  const [cents, setCents] = useState(entry?.amountCents ?? 0);
  const [date, setDate] = useState(entry?.date ?? today());
  const [accountId, setAccountId] = useState(entry?.accountId ?? firstAccount);
  const [toAccountId, setToAccountId] = useState(entry?.toAccountId ?? accounts.find((a) => a.id !== firstAccount)?.id ?? 0);
  const [categoryId, setCategoryId] = useState(entry?.categoryId ?? 0);
  const [touched, setTouched] = useState(false);
  const [hint, setHint] = useState<'history' | 'ai'>();
  // o que está na tela agora, para descartar uma sugestão que chega tarde
  const current = useRef({ type, description, touched });
  current.current = { type, description, touched };
  // como na web: despesa nova nasce em aberto
  const [paid, setPaid] = useState(entry?.paid ?? initialType !== 'expense');
  const [mode, setMode] = useState<Mode>('once');
  const [installments, setInstallments] = useState('2');
  const [frequency, setFrequency] = useState<'weekly' | 'monthly' | 'yearly'>('monthly');
  const [repeatUntil, setRepeatUntil] = useState('');
  const [split, setSplit] = useState<(SplitPerson & { label: string; typed: string; cash: string; paidCents?: number; forgivenCents?: number })[]>(() => {
    if (!entry) return [];
    const nameOf = (id?: number) => people.find((p) => p.id === id)?.name ?? '';
    return splitDraft(entry.amountCents, ledger.shares.filter((x) => x.entryId === entry.id), ledger.settlements, Boolean(entry.groupId || entry.recurrenceId)).map((x) => ({
      personId: x.personId,
      amountCents: x.amountCents,
      label: nameOf(x.personId),
      typed: x.amountCents ? formatAmount(x.amountCents) : '',
      cash: x.cashCents ? formatAmount(x.cashCents) : '',
      cover: nameOf(x.coverId),
      paidCents: x.paidCents,
      forgivenCents: x.forgivenCents,
    }));
  });
  const [newPerson, setNewPerson] = useState('');
  const [notes, setNotes] = useState(entry?.notes ?? '');
  const [tagIds, setTagIds] = useState(() => ledger.entryTags.filter((t) => t.entryId === entry?.id).map((t) => t.tagId));
  const [invoiceMonth, setInvoiceMonth] = useState(entry?.invoiceMonth ?? '');
  const [keypad, setKeypad] = useState(false);
  const [more, setMore] = useState(Boolean(entry));
  const [picking, setPicking] = useState<'account' | 'to' | 'category' | 'tags'>();
  const [busy, setBusy] = useState(false);
  const series = Boolean(entry?.groupId || entry?.recurrenceId);
  const category = categoryId ? ledger.categoryById.get(categoryId) : undefined;
  const [categoryName, setCategoryName] = useState('');
  const account = accounts.find((a) => a.id === accountId);
  const destination = accounts.find((a) => a.id === toAccountId);
  const card = account?.kind === 'card';
  const income = type === 'income';
  const status = card ? 'Compra no cartão' : income ? (paid ? 'Recebido' : 'Receita prevista') : paid ? 'Pago' : 'Despesa prevista';
  const count = mode === 'installments' ? Math.min(120, Math.max(1, Number(installments) || 1)) : 1;
  // numa série o dinheiro é lançado em Pessoas e reembolsos
  const cashable = entry ? !series : mode !== 'repeat';
  // um "-" digitado não pode derrubar a tela
  const valueOf = (v: string) => {
    try {
      return v ? parseBRL(v) : 0;
    } catch {
      return 0;
    }
  };
  const shareInput = split.map((p) => {
    const to = split.findIndex((o) => o !== p && o.label === p.cover);
    return { amountCents: valueOf(p.typed), cashCents: cashable ? valueOf(p.cash) : 0, paidCents: p.paidCents, cover: to < 0 ? undefined : to };
  });
  // o mesmo cálculo que roda ao salvar; sem dinheiro serve de referência para o que passou
  const plan = planSplit(cents, shareInput);
  const base = planSplit(cents, shareInput.map((p) => ({ ...p, cashCents: 0 }))).amounts;
  const given = (on: number) => plan.cash.filter((c) => c.on === on).reduce((sum, c) => sum + c.cents, 0) + (split[on]!.paidCents ?? 0);
  // o que foi perdoado volta a ser seu
  const mine = cents - split.reduce((sum, p, i) => sum + Math.max(0, plan.amounts[i]! - (p.forgivenCents ?? 0)), 0);
  const change = (i: number, patch: Partial<(typeof split)[number]>) => setSplit(split.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  const choose = (id: number, name?: string) => {
    setCategoryId(id);
    setCategoryName(name ?? '');
    setTouched(true);
    setHint(undefined);
    setPicking(undefined);
  };

  // categoria sugerida pelo nome; a IA entra se você tiver posto a chave
  async function suggest() {
    if (entry || touched || type === 'transfer' || description.trim().length < 3) return;
    const { suggest: useAi } = await aiSettings(db);
    const found = await suggestCategory(db, description, type as 'expense' | 'income', useAi ? await classifier() : null, useAi).catch(() => null);
    const now = current.current;
    if (now.touched || now.type !== type || now.description !== description) return;
    setCategoryId(found?.categoryId ?? 0);
    setHint(found?.source);
  }

  async function save() {
    if (busy) return;
    if (!description.trim() || !(cents > 0)) return Alert.alert('Faltou preencher', 'Informe a descrição e um valor maior que zero.');
    if (!accountId) return Alert.alert('Sem conta', 'Crie uma conta em Mais, ou sincronize com o computador.');
    const scope = entry ? await askScope(series) : 'one';
    if (!scope) return;
    setBusy(true);
    const ok = await attempt(
      () =>
        saveEntry(db, {
          id: entry?.id,
          type,
          description,
          amountCents: cents,
          date,
          accountId,
          toAccountId: type === 'transfer' ? toAccountId : null,
          categoryId,
          paid: card ? (entry?.paid ?? false) : paid,
          notes,
          invoiceMonth: invoiceMonth || null,
          tagIds,
          people: split.map((p) => ({
            personId: p.personId,
            name: p.label,
            amountCents: valueOf(p.typed),
            cashCents: cashable ? valueOf(p.cash) : undefined,
            cover: p.cover,
          })),
          scope,
          mode,
          installments: Number(installments),
          frequency,
          repeatUntil,
          categoryTouched: touched,
          categoryHint: hint,
        }),
      (message) => Alert.alert('Não deu certo', message),
    );
    if (ok) router.back();
    else setBusy(false);
  }

  const tab = (value: 'expense' | 'income' | 'transfer', label: string) => (
    <Pressable
      key={value}
      accessibilityLabel={label}
      style={styles.tab}
      onPress={() => {
        setType(value);
        setCategoryId(0);
        setHint(undefined);
        setTouched(false);
        if (!entry) setPaid(value !== 'expense');
      }}
    >
      <Text style={[text.body, type === value && { fontWeight: '700' }]} numberOfLines={1}>{label}</Text>
      {type === value && <View style={styles.mark} />}
    </Pressable>
  );
  const forget = (person: { id: number; name: string }) =>
    Alert.alert(`Excluir “${person.name}” das sugestões?`, 'Dívidas e reembolsos já registrados continuam. Digitar o nome de novo traz a pessoa de volta.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Excluir', style: 'destructive', onPress: () => void forgetPerson(db, person.id).then(onForgot) },
    ]);
  const addPerson = (label: string, personId?: number) => {
    if (label.trim() && !split.some((p) => p.label.toLowerCase() === label.trim().toLowerCase())) setSplit([...split, { personId, label: label.trim(), amountCents: 0, typed: '', cash: '' }]);
    setNewPerson('');
  };
  const input = (label: string, value: string, onChange: (v: string) => void, props: object = {}) => (
    <TextInput accessibilityLabel={label} style={styles.input} placeholderTextColor={color.muted} value={value} onChangeText={onChange} onFocus={() => setKeypad(false)} {...props} />
  );

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: color.panel }}>
      <View {...drag} style={[styles.head, { paddingTop: Platform.OS === 'ios' ? 8 : top + 4, backgroundColor: income ? color.incomeHead : type === 'transfer' ? color.raised : color.expenseHead }]}>
        <Pressable accessibilityLabel="Fechar" hitSlop={8} style={styles.grabber} onPress={() => router.back()}>
          <View style={styles.grip} />
        </Pressable>
        <View style={styles.tabs}>
          {entry ? (
            <Text style={[text.title, styles.tab, { textAlign: 'center' }]}>{type === 'transfer' ? 'Transferência' : status}</Text>
          ) : (
            [tab('expense', 'Despesa'), tab('income', 'Receita'), tab('transfer', 'Transferência')]
          )}
        </View>
        <View style={styles.amountRow}>
          {card ? (
            <View style={{ width: 62 }} />
          ) : (
            <IconButton label={paid ? 'Marcar como previsto' : 'Marcar como pago'} style={styles.status} onPress={() => setPaid(!paid)}>
              {paid ? <ThumbsUp color="#fff" /> : <Clock color="#fff" />}
            </IconButton>
          )}
          <Pressable accessibilityLabel="Valor" style={{ flex: 1 }} onPress={() => setKeypad(true)}>
            <Text style={styles.amount} numberOfLines={1} adjustsFontSizeToFit>
              {formatAmount(cents)}
            </Text>
          </Pressable>
        </View>
        <Text style={[text.muted, { textAlign: 'right', color: 'rgba(255,255,255,0.7)' }]}>{status}</Text>
      </View>

      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 20 }}>
        <View style={styles.field}>
          <Text style={text.body}>Descrição</Text>
          {input('Texto da descrição', description, setDescription, { placeholder: 'Adicione a descrição', onBlur: () => void suggest() })}
        </View>
        {type === 'transfer' ? null : (
          <Field label="Categoria" onPress={() => setPicking('category')}>
            <CategoryIcon name={category?.name ?? categoryName} icon={category?.icon} color={category?.color} size={34} />
            <Text style={text.muted}>{category?.name ?? (categoryName || 'Sem categoria')}</Text>
            {hint && <Text style={[text.muted, { color: color.good }]}>sugerida {hint === 'ai' ? 'pela IA' : 'pelo histórico'}</Text>}
          </Field>
        )}
        <Field label={type === 'transfer' ? 'De' : income ? 'Recebido em' : 'Pago com'} onPress={() => setPicking('account')}>
          {account && <BankBadge {...logo(account)} size={34} />}
          <Text style={text.muted}>{account?.name ?? 'Escolha a conta'}</Text>
        </Field>
        {type === 'transfer' && (
          <Field label="Para" onPress={() => setPicking('to')}>
            {destination && <BankBadge {...logo(destination)} size={34} />}
            <Text style={text.muted}>{destination?.name ?? 'Escolha o destino'}</Text>
          </Field>
        )}
        <DateField value={date} onChange={setDate}>
          {(open) => (
            <Field label="Data" onPress={open}>
              <Calendar size={20} color={color.muted} />
              <Text style={text.muted}>{formatDate(date)}</Text>
            </Field>
          )}
        </DateField>

        <Pressable accessibilityLabel="Mais opções" style={styles.more} onPress={() => setMore(!more)}>
          <Text style={text.body}>Mais opções</Text>
          {more ? <ChevronUp color={color.ink} /> : <ChevronDown color={color.ink} />}
        </Pressable>
        {more && (
          <>
            {!entry && (
              <View style={styles.field}>
                <Text style={text.body}>Repetir ou parcelar</Text>
                <Chips<Mode> options={[['once', 'Única'], ['installments', 'Parcelada'], ['repeat', 'Conta fixa']]} selected={[mode]} onPick={setMode} />
                {mode === 'installments' && (
                  <>
                    {input('Parcelas', installments, setInstallments, { keyboardType: 'number-pad' })}
                    {count > 1 && cents > 0 && <Text style={[text.muted, { color: color.good }]}>{describeParts(splitCents(cents, count))}</Text>}
                  </>
                )}
                {mode === 'repeat' && (
                  <>
                    <Chips<'weekly' | 'monthly' | 'yearly'> options={[['monthly', 'Todo mês'], ['weekly', 'Toda semana'], ['yearly', 'Todo ano']]} selected={[frequency]} onPick={setFrequency} />
                    <DateField value={repeatUntil} onChange={setRepeatUntil}>
                      {(open) => <Button title={repeatUntil ? `Até ${formatDate(repeatUntil)}` : 'Sem data final'} kind="plain" onPress={open} />}
                    </DateField>
                  </>
                )}
              </View>
            )}
            {type === 'expense' && (
              <View style={styles.field}>
                <Text style={text.body}>Dividir e reembolsar</Text>
                <Text style={text.muted}>Quem vai te pagar. Sem valor, divide igualmente.</Text>
                <View style={styles.people}>
                  {people.filter((p) => !p.hidden && !split.some((x) => x.personId === p.id)).map((p) => (
                    <View key={p.id} style={styles.person}>
                      <Pressable accessibilityLabel={p.name} style={styles.personName} onPress={() => addPerson(p.name, p.id)}>
                        <Text style={text.body}>{p.name}</Text>
                      </Pressable>
                      <Pressable accessibilityLabel={`Excluir ${p.name} das sugestões`} style={styles.personDrop} onPress={() => forget(p)}>
                        <X size={14} color={color.muted} />
                      </Pressable>
                    </View>
                  ))}
                </View>
                {split.map((p, i) => {
                  const over = shareInput[i]!.cashCents + (p.paidCents ?? 0) - base[i]!;
                  const open = plan.amounts[i]! - given(i);
                  return (
                    <View key={p.label} style={styles.share}>
                      <View style={styles.value}>
                        <Text style={[text.body, { flex: 1 }]}>{p.label}</Text>
                        {input(`Valor de ${p.label}`, p.typed, (v) => change(i, { typed: maskAmount(v, v.length < p.typed.length) }), {
                          keyboardType: 'number-pad',
                          placeholder: cents > 0 ? formatAmount(plan.amounts[i]!) : 'parte igual',
                        })}
                        <IconButton label={`Tirar ${p.label}`} onPress={() => setSplit(split.filter((_, j) => j !== i))}>
                          <X size={18} color={color.muted} />
                        </IconButton>
                      </View>
                      {cashable && (
                        <View style={styles.value}>
                          <Text style={[text.muted, { flex: 1 }]}>Pagou em dinheiro</Text>
                          {input(`Dinheiro de ${p.label}`, p.cash, (v) => change(i, { cash: maskAmount(v, v.length < p.cash.length) }), {
                            keyboardType: 'number-pad',
                            placeholder: '0,00',
                          })}
                        </View>
                      )}
                      {shareInput[i]!.cashCents > 0 && over > 0 && split.length > 1 && (
                        <>
                          <Text style={text.muted}>Passou {formatBRL(over)}. Foi para:</Text>
                          <Chips<string>
                            options={[['', 'Dividir com todos'] as const, ...split.filter((o) => o !== p).map((o) => [o.label, `Inteirar ${o.label}`] as const)]}
                            selected={[split.some((o) => o !== p && o.label === p.cover) ? p.cover! : '']}
                            onPick={(cover) => change(i, { cover })}
                          />
                        </>
                      )}
                      {cashable && given(i) > 0 && (
                        <Text style={[text.muted, { color: open > 0 ? color.warn : color.good }]}>
                          Parte de {formatBRL(plan.amounts[i]!)}, {open > 0 ? `faltam ${formatBRL(open)}` : 'quitada'}
                        </Text>
                      )}
                    </View>
                  );
                })}
                {split.length > 0 && cents > 0 && (
                  <View style={styles.value}>
                    <Text style={[text.muted, { flex: 1 }]}>Minha parte</Text>
                    <Text style={[text.value, mine < 0 && { color: color.bad }]}>{formatBRL(mine)}</Text>
                  </View>
                )}
                {cashable && split.some((p) => valueOf(p.cash) > 0) && (
                  <Text style={text.muted}>{plan.error ?? 'O valor do lançamento deve ser a conta inteira, incluindo o dinheiro.'}</Text>
                )}
                {input('Nome de quem divide', newPerson, setNewPerson, { placeholder: 'Adicionar pessoa', onSubmitEditing: () => addPerson(newPerson), returnKeyType: 'done' })}
                {newPerson.trim() ? <Button title={`Adicionar ${newPerson.trim()}`} kind="plain" onPress={() => addPerson(newPerson)} /> : null}
              </View>
            )}
            {entry && (type === 'transfer' ? destination?.kind === 'card' : card) && (
              <View style={styles.field}>
                <Text style={text.body}>Fatura</Text>
                <Chips<string>
                  options={[-2, -1, 0, 1, 2, 3].map((n) => addMonths(monthOf(date), n)).map((m) => [m, `${capital(monthName(m))}/${m.slice(2, 4)}`] as const)}
                  selected={[invoiceMonth]}
                  onPick={setInvoiceMonth}
                />
              </View>
            )}
            <View style={styles.field}>
              <Text style={text.body}>Observação</Text>
              {input('Observação', notes, setNotes, { placeholder: 'Opcional' })}
            </View>
            <Field label="Tags" onPress={() => setPicking('tags')}>
              <Text style={text.muted}>{ledger.tags.filter((t) => tagIds.includes(t.id)).map((t) => t.name).join(', ') || (tagIds.length ? `${tagIds.length} escolhida(s)` : 'Adicionar')}</Text>
            </Field>
          </>
        )}
      </ScrollView>

      {keypad ? (
        <Keypad cents={cents} onChange={setCents} onDone={() => setKeypad(false)} />
      ) : (
        <View style={{ alignItems: 'center', paddingTop: 8, paddingBottom: bottom + 12 }}>
          <Pressable accessibilityLabel="Salvar" disabled={busy} onPress={() => void save()} style={[styles.save, busy && { opacity: 0.5 }]}>
            <Check color="#fff" size={34} />
          </Pressable>
        </View>
      )}

      <Sheet visible={Boolean(picking)} onClose={() => setPicking(undefined)}>
        {picking === 'category' && type !== 'transfer' && <CategoryList data={data} type={type} selected={categoryId} onPick={choose} />}
        {(picking === 'account' || picking === 'to') && (
          <OptionList
            options={accountOptions(data, undefined, entry?.accountId).filter((o) => picking === 'account' || o.id !== accountId)}
            selected={[picking === 'account' ? accountId : toAccountId]}
            onPick={(id) => {
              (picking === 'account' ? setAccountId : setToAccountId)(id);
              setPicking(undefined);
            }}
          />
        )}
        {picking === 'tags' && (
          <>
            <OptionList
              placeholder="Buscar ou criar tag"
              options={ledger.tags.map((t) => ({ id: t.id, name: t.name }))}
              selected={tagIds}
              onPick={(id) => setTagIds(tagIds.includes(id) ? tagIds.filter((t) => t !== id) : [...tagIds, id])}
              onCreate={(name) => void createTag(db, name).then((id) => setTagIds((all) => [...all, id]))}
            />
            <Button title="Pronto" onPress={() => setPicking(undefined)} />
          </>
        )}
      </Sheet>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  head: { paddingHorizontal: 18, paddingBottom: 12, gap: 10 },
  grabber: { alignSelf: 'center', paddingHorizontal: 30, paddingVertical: 4 },
  grip: { width: 56, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.45)' },
  tabs: { flexDirection: 'row', alignItems: 'center' },
  tab: { flex: 1, alignItems: 'center', gap: 6 },
  mark: { width: 14, height: 5, borderRadius: 3, backgroundColor: color.ink },
  amountRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  status: { width: 62, height: 62, borderRadius: 31, borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)', alignItems: 'center', justifyContent: 'center' },
  amount: { color: '#fff', fontSize: 52, fontWeight: '700', textAlign: 'right', fontVariant: ['tabular-nums'] },
  field: { paddingHorizontal: 22, paddingVertical: 14, gap: 10, borderBottomWidth: 1, borderBottomColor: color.line },
  value: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 34 },
  input: { flexGrow: 1, color: color.ink, fontSize: 15, borderWidth: 1, borderColor: color.line, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9 },
  more: { flexDirection: 'row', justifyContent: 'center', gap: 8, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: color.line },
  keypad: { backgroundColor: color.canvas, paddingTop: 12, gap: 10, borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  keys: { flexDirection: 'row', justifyContent: 'space-evenly' },
  ring: { borderWidth: 1, borderColor: color.line },
  people: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  share: { gap: 8 },
  person: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: color.line, borderRadius: 20 },
  personName: { paddingLeft: 14, paddingRight: 6, paddingVertical: 8 },
  personDrop: { paddingLeft: 6, paddingRight: 12, paddingVertical: 10 },
  save: { width: 72, height: 72, borderRadius: 36, backgroundColor: color.accent, alignItems: 'center', justifyContent: 'center' },
  option: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 11 },
});
