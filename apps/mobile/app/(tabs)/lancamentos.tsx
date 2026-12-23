import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ChevronRight, Search, SlidersHorizontal, Trash2, X } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, SectionList, StyleSheet, Text, TextInput, View } from 'react-native';
import { monthOf, today } from '@finanzas/core/domain/dates';
import { formatBRL } from '@finanzas/core/domain/money';
import { parsePeriod, PERIOD_OPTIONS, periodLabel, type PeriodKind } from '@finanzas/core/domain/period';
import { deleteEntries } from '@finanzas/core/features/entries';
import { filterEntries, reconcileItems, type Filters } from '@finanzas/core/features/listing';
import { accountBalance, ownAmounts } from '@finanzas/core/features/reports';
import { EntryRow } from '../../src/entry-row';
import { EntrySheet } from '../../src/entry-sheet';
import { FormScreen, type FormSpec, type Values } from '../../src/form-screen';
import { dayLabel } from '../../src/format';
import { attempt, useData } from '../../src/ledger';
import { accountOptions, categoryOptions } from '../../src/pickers';
import { askScope } from '../../src/scope';
import { color } from '../../src/theme';
import { Button, Fab, Header, IconButton, MonthStrip, text } from '../../src/ui';

const TYPES = ['', 'expense', 'expense-unpaid', 'income', 'income-unpaid', 'transfer'];
const TYPE_NAMES = ['Tudo', 'Despesas', 'Despesas não pagas', 'Receitas', 'Receitas não recebidas', 'Transferências'];
const KINDS: PeriodKind[] = ['mes', 'hoje', 'semana', 'fds', '15d', 'intervalo'];
const KIND_NAMES = [...PERIOD_OPTIONS, ['intervalo', 'Intervalo de datas'] as const];

export default function Entries() {
  const params = useLocalSearchParams<{ conta?: string }>();
  const [period, setPeriod] = useState<{ periodo?: string; mes?: string; de?: string; ate?: string }>({ mes: monthOf(today()) });
  const [filters, setFilters] = useState<Filters>({});
  const [query, setQuery] = useState<string>();
  const [open, setOpen] = useState<number>();
  const [selected, setSelected] = useState<number[]>([]);
  const [form, setForm] = useState<FormSpec>();
  const [pending, setPending] = useState(0);
  const { data, error, reload } = useData();
  const shown = parsePeriod(period, today());
  const applied = { ...filters, q: query };
  // vindo de uma conta, ela entra como filtro
  useEffect(() => {
    if (params.conta) setFilters((all) => ({ ...all, conta: params.conta }));
  }, [params.conta]);

  useFocusEffect(
    useCallback(() => {
      if (data) void reconcileItems(data.db, data.ledger, shown.end).then((r) => setPending(r.items.length));
    }, [data, shown.end]),
  );

  const list = data ? filterEntries(data.ledger, shown, applied) : [];
  const days = [...new Set(list.map((e) => e.date))].map((date) => ({ title: dayLabel(date), data: list.filter((e) => e.date === date) }));
  const own = data ? ownAmounts(data.ledger) : null;
  const totals = list.reduce((sum, e) => ({ income: sum.income + own!(e).income, expense: sum.expense + own!(e).expense }), { income: 0, expense: 0 });
  const balance = data
    ? data.ledger.accounts.filter((a) => !a.archived && a.kind === 'account').reduce((sum, a) => sum + accountBalance(data.ledger, a.id), 0)
    : 0;
  const active = Object.entries(applied).some(([k, v]) => k !== 'q' && v) || shown.kind !== 'mes';

  function openFilters() {
    if (!data) return;
    const id = (v?: string) => Number(v ?? 0);
    setForm({
      title: 'Filtros',
      submit: 'Aplicar',
      initial: {
        periodo: KINDS.indexOf(shown.kind),
        de: shown.start,
        ate: shown.end,
        conta: id(applied.conta),
        tipo: TYPES.indexOf(filters.tipo ?? ''),
        categoria: id(filters.categoria),
        tag: id(filters.tag),
      },
      fields: [
        { key: 'periodo', label: 'Período', type: 'select', options: KINDS.map((k, i) => ({ id: i, name: KIND_NAMES.find(([x]) => x === k)![1] })) },
        { key: 'de', label: 'De (intervalo)', type: 'date' },
        { key: 'ate', label: 'Até (intervalo)', type: 'date' },
        { key: 'conta', label: 'Origem', type: 'select', options: [{ id: 0, name: 'Tudo' }, ...accountOptions(data)] },
        { key: 'tipo', label: 'Tipo', type: 'select', options: TYPE_NAMES.map((name, i) => ({ id: i, name })) },
        { key: 'categoria', label: 'Categoria', type: 'select', options: [{ id: 0, name: 'Tudo' }, ...categoryOptions(data, 'expense'), ...categoryOptions(data, 'income')] },
        { key: 'tag', label: 'Tag', type: 'select', options: [{ id: 0, name: 'Tudo' }, ...data.ledger.tags.map((t) => ({ id: t.id, name: t.name }))] },
      ],
      save: async (v: Values) => {
        const kind = KINDS[Number(v.periodo)]!;
        setPeriod(kind === 'mes' ? { mes: shown.month } : kind === 'intervalo' ? { periodo: kind, de: String(v.de), ate: String(v.ate) } : { periodo: kind });
        const some = (value: unknown) => (value ? String(value) : undefined);
        router.setParams({ conta: '' });
        setFilters({ conta: some(v.conta), tipo: TYPES[Number(v.tipo)] || undefined, categoria: some(v.categoria), tag: some(v.tag) });
      },
      extra: [{ title: 'Limpar filtros', run: async () => (router.setParams({ conta: '' }), setFilters({}), setPeriod({ mes: monthOf(today()) })) }],
    });
  }

  async function removeSelected() {
    const series = list.some((e) => selected.includes(e.id) && (e.groupId || e.recurrenceId));
    const scope = await askScope(series);
    if (!scope) return;
    Alert.alert(`Excluir ${selected.length} lançamento(s)?`, 'Não dá para desfazer.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Excluir',
        style: 'destructive',
        onPress: () =>
          void attempt(() => deleteEntries(data!.db, selected, scope), (m) => Alert.alert('Não deu certo', m)).then(async () => {
            setSelected([]);
            await reload();
          }),
      },
    ]);
  }

  const toggle = (id: number) => setSelected(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  const total = (label: string, cents: number, tone: string) => (
    <View style={{ flex: 1, alignItems: 'center' }}>
      <Text style={[text.value, { color: tone }]}>{formatBRL(cents)}</Text>
      <Text style={text.muted}>{label}</Text>
    </View>
  );

  return (
    <View style={{ flex: 1 }}>
      {selected.length > 0 ? (
        <Header
          title={`${selected.length} selecionado(s)`}
          right={
            <>
              <IconButton label="Excluir selecionados" onPress={() => void removeSelected()}>
                <Trash2 color={color.bad} />
              </IconButton>
              <IconButton label="Cancelar seleção" onPress={() => setSelected([])}>
                <X color={color.ink} />
              </IconButton>
            </>
          }
        />
      ) : (
        <Header
          title="Fluxo de caixa"
          right={
            <>
              <IconButton label="Buscar" onPress={() => setQuery(query === undefined ? '' : undefined)}>
                <Search color={query === undefined ? color.muted : color.good} />
              </IconButton>
              <IconButton label="Filtros" onPress={openFilters}>
                <SlidersHorizontal color={active ? color.good : color.muted} />
              </IconButton>
            </>
          }
        />
      )}
      {query !== undefined && (
        <View style={styles.search}>
          <TextInput accessibilityLabel="Texto da busca" autoFocus style={{ color: color.ink, fontSize: 15 }} placeholder="Buscar pela descrição" placeholderTextColor={color.muted} value={query} onChangeText={setQuery} />
        </View>
      )}
      {shown.kind === 'mes' ? (
        <MonthStrip month={shown.month} onChange={(mes) => setPeriod({ mes })} />
      ) : (
        <View style={styles.period}>
          <Text style={text.body}>{periodLabel(shown)}</Text>
          <Button title="Voltar ao mês" kind="plain" onPress={() => setPeriod({ mes: monthOf(today()) })} />
        </View>
      )}
      <View style={{ flex: 1 }}>
        <SectionList
          sections={days}
          keyExtractor={(e) => String(e.id)}
          contentContainerStyle={{ paddingBottom: 90 }}
          stickySectionHeadersEnabled={false}
          ListHeaderComponent={
            pending > 0 ? (
              <Pressable accessibilityLabel="Lançamentos para conciliar" style={styles.banner} onPress={() => router.push({ pathname: '/conciliar', params: { end: shown.end } })}>
                <Text style={[text.body, { flex: 1 }]}>Lançamentos para conciliar</Text>
                <Text style={text.muted}>{pending}</Text>
                <ChevronRight color={color.good} />
              </Pressable>
            ) : undefined
          }
          ListEmptyComponent={<Text style={[text.muted, { padding: 18 }]}>{error || (data ? 'Nenhum lançamento neste período.' : 'Abrindo…')}</Text>}
          renderSectionHeader={({ section }) => <Text style={styles.day}>{section.title}</Text>}
          renderItem={({ item }) => (
            <EntryRow
              entry={item}
              ledger={data!.ledger}
              selected={selected.includes(item.id)}
              onPress={() => (selected.length ? toggle(item.id) : setOpen(item.id))}
              onLongPress={() => toggle(item.id)}
            />
          )}
        />
        <Fab />
      </View>
      <View style={styles.footer}>
        {total('entradas', totals.income, color.good)}
        {total('saídas', -totals.expense, color.bad)}
        {total('saldo', balance, color.info)}
      </View>
      {data && <EntrySheet data={data} entry={data.ledger.entries.find((e) => e.id === open)} onClose={() => setOpen(undefined)} onChange={reload} />}
      {form && <FormScreen spec={form} onClose={() => setForm(undefined)} onDone={() => {}} />}
    </View>
  );
}

const styles = StyleSheet.create({
  search: { paddingHorizontal: 18, paddingVertical: 10, backgroundColor: color.panel },
  period: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 8, backgroundColor: color.panel },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 10, margin: 14, paddingHorizontal: 18, paddingVertical: 14, borderRadius: 30, borderWidth: 1, borderColor: color.accent },
  day: { color: color.muted, fontSize: 14, fontWeight: '600', paddingHorizontal: 18, paddingTop: 16, paddingBottom: 8, backgroundColor: color.panel },
  footer: { flexDirection: 'row', backgroundColor: color.panel, borderTopWidth: 1, borderTopColor: color.line, paddingVertical: 10 },
});
