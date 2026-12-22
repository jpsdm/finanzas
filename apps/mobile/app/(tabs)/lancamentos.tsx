import { useState } from 'react';
import { SectionList, StyleSheet, Text, View } from 'react-native';
import { monthOf, today } from '@finanzas/core/domain/dates';
import { formatBRL } from '@finanzas/core/domain/money';
import { accountBalance, monthTotals } from '@finanzas/core/features/reports';
import { EntryRow } from '../../src/entry-row';
import { EntrySheet } from '../../src/entry-sheet';
import { dayLabel } from '../../src/format';
import { useData } from '../../src/ledger';
import { color } from '../../src/theme';
import { Fab, Header, MonthStrip, text } from '../../src/ui';

export default function Entries() {
  const [month, setMonth] = useState(monthOf(today()));
  const [open, setOpen] = useState<number>();
  const { data, error, reload } = useData();
  const list = (data?.ledger.entries ?? [])
    .filter((e) => monthOf(e.date) === month && !e.pixEntryId)
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  const days = [...new Set(list.map((e) => e.date))].map((date) => ({ title: dayLabel(date), data: list.filter((e) => e.date === date) }));
  const totals = data ? monthTotals(data.ledger, month) : { income: 0, expense: 0 };
  const balance = data
    ? data.ledger.accounts.filter((a) => !a.archived && a.kind === 'account').reduce((sum, a) => sum + accountBalance(data.ledger, a.id), 0)
    : 0;
  const total = (label: string, cents: number, tone: string) => (
    <View style={{ flex: 1, alignItems: 'center' }}>
      <Text style={[text.value, { color: tone }]}>{formatBRL(cents)}</Text>
      <Text style={text.muted}>{label}</Text>
    </View>
  );

  return (
    <View style={{ flex: 1 }}>
      <Header title="Fluxo de caixa" />
      <MonthStrip month={month} onChange={setMonth} />
      <View style={{ flex: 1 }}>
        <SectionList
          sections={days}
          keyExtractor={(e) => String(e.id)}
          contentContainerStyle={{ paddingBottom: 90 }}
          stickySectionHeadersEnabled={false}
          ListEmptyComponent={<Text style={[text.muted, { padding: 18 }]}>{error || (data ? 'Nenhum lançamento neste mês.' : 'Abrindo…')}</Text>}
          renderSectionHeader={({ section }) => <Text style={styles.day}>{section.title}</Text>}
          renderItem={({ item }) => <EntryRow entry={item} ledger={data!.ledger} onPress={() => setOpen(item.id)} />}
        />
        <Fab />
      </View>
      <View style={styles.footer}>
        {total('entradas', totals.income, color.good)}
        {total('saídas', -totals.expense, color.bad)}
        {total('saldo', balance, color.info)}
      </View>
      {data && <EntrySheet data={data} entry={data.ledger.entries.find((e) => e.id === open)} onClose={() => setOpen(undefined)} onChange={reload} />}
    </View>
  );
}

const styles = StyleSheet.create({
  day: { color: color.muted, fontSize: 14, fontWeight: '600', paddingHorizontal: 18, paddingTop: 16, paddingBottom: 8, backgroundColor: color.panel },
  footer: { flexDirection: 'row', backgroundColor: color.panel, borderTopWidth: 1, borderTopColor: color.line, paddingVertical: 10 },
});
