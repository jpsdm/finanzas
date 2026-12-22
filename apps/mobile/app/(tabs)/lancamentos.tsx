import { router } from 'expo-router';
import { Check, Plus } from 'lucide-react-native';
import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { formatDate, monthOf, today } from '@finanzas/core/domain/dates';
import { formatBRL } from '@finanzas/core/domain/money';
import { CategoryIcon } from '../../src/category-icon';
import { useLedger } from '../../src/ledger';
import { color } from '../../src/theme';
import { MonthPicker, text } from '../../src/ui';

export default function Entries() {
  const [month, setMonth] = useState(monthOf(today()));
  const { ledger, error } = useLedger();
  const list = (ledger?.entries ?? [])
    .filter((e) => monthOf(e.date) === month && !e.pixEntryId)
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  const categories = new Map(ledger?.categories.map((c) => [c.id, c]));

  return (
    <View style={{ flex: 1 }}>
      <View style={{ padding: 16 }}>
        <MonthPicker month={month} onChange={setMonth} />
      </View>
      <FlatList
        data={list}
        keyExtractor={(e) => String(e.id)}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 96 }}
        ListEmptyComponent={<Text style={text.muted}>{error || 'Nenhum lançamento neste mês.'}</Text>}
        renderItem={({ item }) => {
          const category = item.categoryId ? categories.get(item.categoryId) : undefined;
          const sign = item.type === 'income' ? color.good : item.type === 'expense' ? color.bad : color.muted;
          return (
            <Pressable style={styles.row} onPress={() => router.push({ pathname: '/lancamento', params: { id: item.id } })}>
              <CategoryIcon
                name={item.type === 'transfer' ? 'transferência' : category?.name}
                icon={item.type === 'transfer' ? 'transfer' : category?.icon}
                color={category?.color}
              />
              <View style={{ flex: 1 }}>
                <Text style={text.body} numberOfLines={1}>{item.description}</Text>
                <Text style={text.muted} numberOfLines={1}>
                  {formatDate(item.date)} · {category?.name ?? (item.type === 'transfer' ? 'Transferência' : 'Sem categoria')}
                </Text>
              </View>
              <Text style={[text.value, { color: sign }]}>{formatBRL(item.amountCents)}</Text>
              {item.paid ? <Check size={16} color={color.good} /> : <View style={{ width: 16 }} />}
            </Pressable>
          );
        }}
      />
      <Pressable accessibilityLabel="Novo lançamento" style={styles.add} onPress={() => router.push('/lancamento')}>
        <Plus color="#fff" />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: color.line },
  add: { position: 'absolute', right: 20, bottom: 20, width: 56, height: 56, borderRadius: 28, backgroundColor: color.accent, alignItems: 'center', justifyContent: 'center', elevation: 4 },
});
