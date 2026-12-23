import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { addMonths } from '@finanzas/core/domain/dates';
import { budgetStatus } from '@finanzas/core/features/reports';
import type { Data } from './ledger';
import { monthName } from './format';
import { color } from './theme';
import { text } from './ui';

export type Limit = Awaited<ReturnType<typeof budgetStatus>>[number] & { previousCents: number };

/** Os limites do mês, com o gasto do mês anterior para comparar. */
export function useLimits(data: Data | undefined, month: string) {
  const [limits, setLimits] = useState<Limit[]>([]);
  useFocusEffect(
    useCallback(() => {
      if (!data) return;
      let current = true;
      void Promise.all([budgetStatus(data.db, data.ledger, month), budgetStatus(data.db, data.ledger, addMonths(month, -1))]).then(([now, before]) => {
        const spent = new Map(before.map((b) => [b.category.id, b.spentCents]));
        if (current) setLimits(now.filter((l) => l.limitCents).map((l) => ({ ...l, previousCents: spent.get(l.category.id) ?? 0 })));
      });
      return () => {
        current = false;
      };
    }, [data, month]),
  );
  return limits;
}

export const limitTone = (l: Limit) => (l.spentCents > l.limitCents ? color.bad : l.spentCents > l.limitCents * 0.6 ? color.warn : color.good);

export function LimitBar({ limit }: { limit: Limit }) {
  const used = Math.min(1, limit.spentCents / limit.limitCents);
  return (
    <View style={styles.track}>
      <View style={{ height: `${used * 100}%`, backgroundColor: limitTone(limit) }} />
    </View>
  );
}

export function Comparison({ limit, month }: { limit: Limit; month: string }) {
  if (!limit.previousCents) return null;
  const change = (limit.spentCents / limit.previousCents - 1) * 100;
  const up = change > 0;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View style={[styles.badge, { backgroundColor: up ? '#fdf1ea' : '#e2fbe8' }]}>
        <Text style={{ color: up ? '#c23a3f' : '#2e8a47', fontWeight: '700', fontSize: 13 }}>
          {up ? '▲ +' : '▼ '}
          {change.toFixed(2).replace('.', ',')}%
        </Text>
      </View>
      <Text style={[text.muted, { flex: 1 }]}>comparado ao mês anterior {monthName(addMonths(month, -1))}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  track: { width: 24, height: 96, alignSelf: 'center', borderRadius: 4, backgroundColor: color.raised, justifyContent: 'flex-end', overflow: 'hidden' },
  badge: { borderRadius: 4, paddingHorizontal: 8, paddingVertical: 8 },
});
