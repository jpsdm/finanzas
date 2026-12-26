import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { addDays, addMonths, calendarDays, formatDate, monthLabel, monthOf, today } from '@finanzas/core/domain/dates';
import { color } from './theme';

const WEEK = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

export function CalendarPanel({ value, onPick }: { value: string; onPick: (date: string) => void }) {
  const now = today();
  const [view, setView] = useState(monthOf(value || now));

  const arrow = (label: string, months: number, Icon: typeof ChevronLeft) => (
    <Pressable accessibilityLabel={label} hitSlop={6} style={styles.arrow} onPress={() => setView(addMonths(view, months))}>
      <Icon size={20} color={color.muted} />
    </Pressable>
  );
  const shortcut = (label: string, date: string) => (
    <Pressable style={[styles.shortcut, value === date && { backgroundColor: color.accentSoft }]} onPress={() => onPick(date)}>
      <Text style={styles.shortcutText}>{label}</Text>
    </Pressable>
  );

  return (
    <View style={styles.panel}>
      <View style={styles.head}>
        {arrow('Ano anterior', -12, ChevronsLeft)}
        {arrow('Mês anterior', -1, ChevronLeft)}
        <Text style={styles.month}>{monthLabel(view)}</Text>
        {arrow('Próximo mês', 1, ChevronRight)}
        {arrow('Próximo ano', 12, ChevronsRight)}
      </View>
      <View style={styles.grid}>
        {WEEK.map((day, i) => (
          <View key={`w${i}`} style={styles.cell}>
            <Text style={styles.week}>{day}</Text>
          </View>
        ))}
        {calendarDays(view).map((date) => {
          const selected = date === value;
          return (
            <Pressable key={date} accessibilityLabel={formatDate(date)} accessibilityState={{ selected }} style={styles.cell} onPress={() => onPick(date)}>
              <View style={[styles.day, date === now && styles.today, selected && styles.selected]}>
                <Text style={[styles.number, monthOf(date) !== view && styles.outside, selected && styles.selectedText]}>{Number(date.slice(8))}</Text>
              </View>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.shortcuts}>
        {shortcut('Ontem', addDays(now, -1))}
        {shortcut('Hoje', now)}
        {shortcut('Amanhã', addDays(now, 1))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { alignSelf: 'stretch', backgroundColor: color.panel, borderWidth: 1, borderColor: color.line, borderRadius: 16, padding: 10, gap: 8 },
  head: { flexDirection: 'row', alignItems: 'center' },
  arrow: { padding: 8 },
  month: { flex: 1, textAlign: 'center', color: color.ink, fontSize: 16, fontWeight: '600' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, alignItems: 'center', justifyContent: 'center', paddingVertical: 2 },
  week: { color: color.muted, fontSize: 12, paddingVertical: 4 },
  day: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  today: { borderWidth: 1, borderColor: color.accent },
  selected: { backgroundColor: color.accent, borderColor: color.accent },
  number: { color: color.ink, fontSize: 15 },
  outside: { color: color.muted, opacity: 0.5 },
  selectedText: { color: '#fff', fontWeight: '700' },
  shortcuts: { flexDirection: 'row', gap: 8, borderTopWidth: 1, borderTopColor: color.line, paddingTop: 8 },
  shortcut: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 10 },
  shortcutText: { color: color.good, fontSize: 14, fontWeight: '600' },
});
