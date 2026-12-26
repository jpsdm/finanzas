import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { formatDate } from '@finanzas/core/domain/dates';
import { formatBRL } from '@finanzas/core/domain/money';
import { dailyTotals, HEAT_ALPHA, HEAT_METRICS, heatLevels, heatValue, type HeatMetric, type Ledger } from '@finanzas/core/features/reports';
import { color } from './theme';
import { Card, text } from './ui';

const TONE: Record<HeatMetric, string> = { expense: color.bad, income: color.good, count: color.info };
const WEEK = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

const fill = (metric: HeatMetric, level: number) =>
  level ? `${TONE[metric]}${Math.round(HEAT_ALPHA[level]! * 255).toString(16).padStart(2, '0')}` : color.inset;
const describe = (value: number, metric: HeatMetric) =>
  metric === 'count' ? `${value} ${value === 1 ? 'movimentação' : 'movimentações'}` : formatBRL(value);

export function HeatCalendar({ ledger, month }: { ledger: Ledger; month: string }) {
  const [metric, setMetric] = useState<HeatMetric>('expense');
  const [chosen, setChosen] = useState<string>();
  const days = dailyTotals(ledger, month);
  const values = days.map((d) => heatValue(d, metric));
  const levels = heatLevels(values);
  const total = values.reduce((sum, v) => sum + v, 0);
  const blanks = new Date(`${month}-01T00:00:00Z`).getUTCDay();
  const top = days
    .map((day, i) => ({ day, value: values[i]! }))
    .filter((x) => x.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, 5);
  const selected = days.find((d) => d.date === chosen) ?? top[0]?.day;

  return (
    <>
      <Card>
        <View style={styles.metrics}>
          {HEAT_METRICS.map(([id, label]) => (
            <Pressable
              key={id}
              accessibilityRole="button"
              accessibilityState={{ selected: metric === id }}
              style={[styles.metric, metric === id && { backgroundColor: color.raised }]}
              onPress={() => (setMetric(id), setChosen(undefined))}
            >
              <Text numberOfLines={1} style={[text.muted, metric === id && { color: color.ink }]}>{label}</Text>
            </Pressable>
          ))}
        </View>
        <Text style={text.muted}>{describe(total, metric)} no mês</Text>
        <View style={styles.grid}>
          {WEEK.map((name, i) => (
            <Text key={`w${i}`} style={[text.muted, styles.cell, styles.weekday]}>{name}</Text>
          ))}
          {Array.from({ length: blanks }, (_, i) => (
            <View key={`b${i}`} style={styles.cell} />
          ))}
          {days.map((day, i) => (
            <Pressable
              key={day.date}
              accessibilityLabel={`${formatDate(day.date)}: ${describe(values[i]!, metric)}`}
              style={styles.cell}
              onPress={() => setChosen(day.date)}
            >
              <View style={[styles.day, { backgroundColor: fill(metric, levels[i]!) }, selected?.date === day.date && styles.selected]}>
                <Text style={levels[i] ? text.body : text.muted}>{Number(day.date.slice(8))}</Text>
              </View>
            </Pressable>
          ))}
        </View>
        <View style={styles.legend}>
          <Text style={text.muted}>menos</Text>
          {[0, 1, 2, 3, 4].map((level) => (
            <View key={level} style={[styles.swatch, { backgroundColor: fill(metric, level) }]} />
          ))}
          <Text style={text.muted}>mais</Text>
        </View>
      </Card>
      {selected ? (
        <Card>
          <Text style={text.title}>{formatDate(selected.date)}</Text>
          {selected.items.map((item) => (
            <View key={item.id} style={styles.line}>
              <Text style={[text.body, { flex: 1 }]} numberOfLines={1}>{item.description}</Text>
              {item.outside && <Text style={text.muted}>fora do total</Text>}
              <Text style={[text.value, { color: item.outside ? color.muted : item.type === 'expense' ? color.bad : color.good }]}>{formatBRL(item.cents)}</Text>
            </View>
          ))}
          {!selected.items.length && <Text style={text.muted}>Nada neste dia.</Text>}
        </Card>
      ) : (
        <Text style={text.muted}>Sem dados neste mês.</Text>
      )}
      {top.length > 0 && (
        <Card>
          <Text style={text.title}>Dias que mais pesaram</Text>
          {top.map(({ day, value }) => (
            <Pressable key={day.date} style={styles.line} onPress={() => setChosen(day.date)}>
              <Text style={[text.body, { flex: 1 }]}>{formatDate(day.date)}</Text>
              <Text style={text.value}>{describe(value, metric)}</Text>
            </Pressable>
          ))}
        </Card>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  metrics: { flexDirection: 'row', backgroundColor: color.inset, borderRadius: 999, padding: 4 },
  metric: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 999 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, padding: 2 },
  weekday: { textAlign: 'center' },
  day: { aspectRatio: 1, borderRadius: 8, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'transparent' },
  selected: { borderColor: color.ink },
  legend: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 6 },
  swatch: { width: 16, height: 16, borderRadius: 4 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderTopWidth: 1, borderTopColor: color.line },
});
