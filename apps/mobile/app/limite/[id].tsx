import { useLocalSearchParams } from 'expo-router';
import { Pencil } from 'lucide-react-native';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { monthOf, today } from '@finanzas/core/domain/dates';
import { formatBRL } from '@finanzas/core/domain/money';
import { ownAmounts } from '@finanzas/core/features/reports';
import { limitForm } from '../../src/budgets';
import { EntryRow } from '../../src/entry-row';
import { EntrySheet } from '../../src/entry-sheet';
import { dayLabel } from '../../src/format';
import { FormScreen, type FormSpec } from '../../src/form-screen';
import { useData } from '../../src/ledger';
import { Comparison, LimitBar, useLimits } from '../../src/limits';
import { color } from '../../src/theme';
import { Header, IconButton, MonthStrip, text } from '../../src/ui';

export default function LimitDetail() {
  const params = useLocalSearchParams<{ id: string; month?: string }>();
  const [month, setMonth] = useState(params.month ?? monthOf(today()));
  const [open, setOpen] = useState<number>();
  const { data, reload } = useData();
  const [form, setForm] = useState<FormSpec>();
  const limit = useLimits(data, month).find((l) => l.category.id === Number(params.id));
  const category = data?.ledger.categoryById.get(Number(params.id));

  const own = data ? ownAmounts(data.ledger) : null;
  const inCategory = (id: number | null) => id === Number(params.id) || (id !== null && data?.ledger.categoryById.get(id)?.parentId === Number(params.id));
  const list = (data?.ledger.entries ?? [])
    .filter((e) => monthOf(e.date) === month && inCategory(e.categoryId) && own!(e).expense !== 0)
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  const dates = [...new Set(list.map((e) => e.date))];

  return (
    <View style={{ flex: 1 }}>
      <Header
        title={category?.name ?? 'Limite'}
        back
        right={
          data && (
            <IconButton label="Editar limite" onPress={() => setForm(limitForm(data, month, Number(params.id), limit?.limitCents))}>
              <Pencil color={color.good} />
            </IconButton>
          )
        }
      />
      <MonthStrip month={month} onChange={setMonth} />
      <ScrollView>
        {limit ? (
          <View style={styles.summary}>
            <View style={{ flex: 1, gap: 8 }}>
              <Text style={text.muted}>{limit.spentCents > limit.limitCents ? 'Limite de gasto excedido' : 'Disponível'}</Text>
              <Text style={[text.big, { color: limit.spentCents > limit.limitCents ? color.bad : color.ink }]}>{formatBRL(limit.limitCents - limit.spentCents)}</Text>
              <Text style={text.muted}>de {formatBRL(limit.limitCents)}</Text>
              <Comparison limit={limit} month={month} />
            </View>
            <LimitBar limit={limit} />
          </View>
        ) : (
          <Text style={[text.muted, { padding: 18 }]}>Sem limite neste mês.</Text>
        )}
        <Text style={[text.title, { padding: 18 }]}>Lançamentos do mês</Text>
        {dates.map((date) => (
          <View key={date}>
            <Text style={styles.day}>{dayLabel(date)}</Text>
            {list.filter((e) => e.date === date).map((e) => (
              <EntryRow key={e.id} entry={e} ledger={data!.ledger} onPress={() => setOpen(e.id)} />
            ))}
          </View>
        ))}
      </ScrollView>
      {data && <EntrySheet data={data} entry={data.ledger.entries.find((e) => e.id === open)} onClose={() => setOpen(undefined)} onChange={reload} />}
      {form && <FormScreen spec={form} onClose={() => setForm(undefined)} onDone={reload} />}
    </View>
  );
}

const styles = StyleSheet.create({
  summary: { flexDirection: 'row', gap: 16, padding: 20, backgroundColor: color.panel },
  day: { color: color.muted, fontSize: 14, paddingHorizontal: 18, paddingVertical: 10, backgroundColor: color.panel },
});
