import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { monthOf, today } from '@finanzas/core/domain/dates';
import { formatAmount, formatBRL } from '@finanzas/core/domain/money';
import { breakdown, cashflow } from '@finanzas/core/features/reports';
import { CategoryIcon } from '../../src/category-icon';
import { HeatCalendar } from '../../src/heat-calendar';
import { Donut } from '../../src/donut';
import { capital, monthName } from '../../src/format';
import { useData, type Data } from '../../src/ledger';
import { color } from '../../src/theme';
import { Card, Header, MonthStrip, text } from '../../src/ui';

const TABS = [['category', 'Categorias'], ['balance', 'Balanço'], ['account', 'Contas'], ['tag', 'Tags'], ['calendar', 'Calendário']] as const;

function Slices({ data, month, by, kind, title }: { data: Data; month: string; by: 'category' | 'tag' | 'account'; kind: 'expense' | 'income'; title: string }) {
  const slices = breakdown(data.ledger, month, by, kind);
  const total = slices.reduce((sum, s) => sum + s.cents, 0);
  return (
    <Card>
      <Text style={text.title}>{title}</Text>
      {slices.length ? <Donut data={slices} /> : <Text style={text.muted}>Sem dados neste mês.</Text>}
      {slices.map((s) => {
        const category = by === 'category' ? data.ledger.categoryById.get(s.id) : undefined;
        return (
          <View key={s.id} style={styles.line}>
            <CategoryIcon name={s.name} icon={by === 'tag' ? 'tag' : category?.icon} color={s.color} size={40} />
            <Text style={[text.body, { flex: 1 }]}>{s.name}</Text>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={text.value}>{formatAmount(s.cents)}</Text>
              <Text style={text.muted}>{((s.cents / total) * 100).toFixed(2).replace('.', ',')}%</Text>
            </View>
          </View>
        );
      })}
    </Card>
  );
}

export default function Reports() {
  const [month, setMonth] = useState(monthOf(today()));
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('category');
  const { data } = useData();
  const months = data && tab === 'balance' ? cashflow(data.ledger, month) : [];
  const top = Math.max(1, ...months.flatMap((m) => [m.income, m.expense]));

  return (
    <View style={{ flex: 1 }}>
      <Header title="Relatórios" />
      <MonthStrip month={month} onChange={setMonth} />
      <View style={styles.tabs}>
        {TABS.map(([id, label]) => (
          <Pressable key={id} accessibilityLabel={label} style={[styles.tab, tab === id && styles.tabOn]} onPress={() => setTab(id)}>
            <Text style={[text.body, { color: tab === id ? color.good : color.muted }]}>{label}</Text>
          </Pressable>
        ))}
      </View>
      <ScrollView contentContainerStyle={{ padding: 14, gap: 14 }}>
        {data && tab === 'calendar' && <HeatCalendar key={month} ledger={data.ledger} month={month} />}
        {data && tab !== 'balance' && tab !== 'calendar' && (
          <>
            <Slices data={data} month={month} by={tab} kind="expense" title="Despesas" />
            <Slices data={data} month={month} by={tab} kind="income" title="Receitas" />
          </>
        )}
        {months.map((m) => (
          <Card key={m.month}>
            <View style={styles.between}>
              <Text style={text.title}>{capital(monthName(m.month))}</Text>
              <Text style={[text.value, { color: m.income < m.expense ? color.bad : color.good }]}>{formatBRL(m.income - m.expense)}</Text>
            </View>
            {([['Entradas', m.income, color.good], ['Saídas', m.expense, color.bad]] as const).map(([label, cents, tone]) => (
              <View key={label} style={{ gap: 4 }}>
                <View style={styles.between}>
                  <Text style={text.muted}>{label}</Text>
                  <Text style={text.muted}>{formatBRL(cents)}</Text>
                </View>
                <View style={[styles.bar, { width: `${Math.max(1, (cents / top) * 100)}%`, backgroundColor: tone }]} />
              </View>
            ))}
          </Card>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  tabs: { flexDirection: 'row', backgroundColor: color.panel },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 14, borderBottomWidth: 3, borderBottomColor: 'transparent' },
  tabOn: { borderBottomColor: color.accent },
  line: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 8, borderTopWidth: 1, borderTopColor: color.line },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  bar: { height: 8, borderRadius: 4 },
});
