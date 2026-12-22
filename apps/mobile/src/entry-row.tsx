import { Clock, CreditCard } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { formatAmount } from '@finanzas/core/domain/money';
import type { Ledger } from '@finanzas/core/features/reports';
import { CategoryIcon } from './category-icon';
import { color } from './theme';
import { text } from './ui';

export type Entry = Ledger['entries'][number];

export const signed = (e: Entry) => `${e.type === 'expense' ? '-' : e.type === 'income' ? '+' : ''}${formatAmount(e.amountCents)}`;

export function EntryIcon({ entry, ledger, size = 40 }: { entry: Entry; ledger: Ledger; size?: number }) {
  const category = entry.categoryId ? ledger.categoryById.get(entry.categoryId) : undefined;
  const transfer = entry.type === 'transfer';
  return (
    <CategoryIcon name={transfer ? 'transferência' : category?.name} icon={transfer ? 'transfer' : category?.icon} color={category?.color} size={size} />
  );
}

export function EntryRow({ entry, ledger, onPress, onLongPress, selected }: { entry: Entry; ledger: Ledger; onPress: () => void; onLongPress?: () => void; selected?: boolean }) {
  const account = ledger.accountById.get(entry.accountId);
  return (
    <Pressable style={[styles.row, selected && { backgroundColor: color.accentSoft }]} onPress={onPress} onLongPress={onLongPress}>
      <View>
        <EntryIcon entry={entry} ledger={ledger} />
        {/* compra no cartão não tem pago ou não pago: quem vence é a fatura */}
        {!entry.paid && account?.kind !== 'card' && (
          <View accessibilityLabel="Previsto" style={styles.pending}>
            <Clock size={11} color={color.warn} />
          </View>
        )}
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={text.body} numberOfLines={1}>{entry.description}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text style={text.muted} numberOfLines={1}>{account?.name}</Text>
          {account?.kind === 'card' && <CreditCard size={13} color={color.good} />}
        </View>
      </View>
      <Text style={[text.value, entry.type === 'income' && { color: color.good }]}>{signed(entry)}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, paddingHorizontal: 18, backgroundColor: color.panel, borderBottomWidth: 1, borderBottomColor: color.line },
  pending: { position: 'absolute', right: -5, bottom: -3, padding: 3, borderRadius: 10, backgroundColor: color.raised },
});
