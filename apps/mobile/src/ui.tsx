import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { addMonths, monthLabel } from '@finanzas/core/domain/dates';
import { color } from './theme';

export const Card = ({ children, style }: { children: ReactNode; style?: ViewStyle }) => <View style={[styles.card, style]}>{children}</View>;

export function Button({ title, onPress, kind = 'primary', disabled }: { title: string; onPress: () => void; kind?: 'primary' | 'plain' | 'danger'; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.button, kind !== 'primary' && styles.plain, (pressed || disabled) && { opacity: 0.6 }]}
    >
      <Text style={[styles.buttonText, kind === 'danger' && { color: color.bad }]}>{title}</Text>
    </Pressable>
  );
}

export function MonthPicker({ month, onChange }: { month: string; onChange: (month: string) => void }) {
  return (
    <View style={styles.month}>
      <Pressable accessibilityLabel="Mês anterior" hitSlop={12} onPress={() => onChange(addMonths(month, -1))}>
        <ChevronLeft color={color.muted} />
      </Pressable>
      <Text style={styles.monthText}>{monthLabel(month).replace(/^./, (c) => c.toUpperCase())}</Text>
      <Pressable accessibilityLabel="Próximo mês" hitSlop={12} onPress={() => onChange(addMonths(month, 1))}>
        <ChevronRight color={color.muted} />
      </Pressable>
    </View>
  );
}

export const text = StyleSheet.create({
  body: { color: color.ink, fontSize: 15 },
  muted: { color: color.muted, fontSize: 13 },
  title: { color: color.ink, fontSize: 16, fontWeight: '600' },
  value: { color: color.ink, fontSize: 16, fontVariant: ['tabular-nums'] },
});

const styles = StyleSheet.create({
  card: { backgroundColor: color.panel, borderColor: color.line, borderWidth: 1, borderRadius: 15, padding: 16, gap: 10 },
  button: { backgroundColor: color.accent, borderRadius: 12, paddingVertical: 13, paddingHorizontal: 16, alignItems: 'center' },
  plain: { backgroundColor: 'transparent', borderColor: color.line, borderWidth: 1 },
  buttonText: { color: color.ink, fontWeight: '600', fontSize: 15 },
  month: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4 },
  monthText: { color: color.ink, fontSize: 17, fontWeight: '600' },
});
