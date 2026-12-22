import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { monthOf, today } from '@finanzas/core/domain/dates';
import { formatBRL } from '@finanzas/core/domain/money';
import { accountBalance, invoice, monthTotals } from '@finanzas/core/features/reports';
import { useLedger } from '../../src/ledger';
import { color } from '../../src/theme';
import { Card, MonthPicker, text } from '../../src/ui';

const Line = ({ label, cents, tone }: { label: string; cents: number; tone?: string }) => (
  <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
    <Text style={text.body}>{label}</Text>
    <Text style={[text.value, tone ? { color: tone } : null]}>{formatBRL(cents)}</Text>
  </View>
);

export default function Overview() {
  const [month, setMonth] = useState(monthOf(today()));
  const { ledger, error } = useLedger();
  if (!ledger) return <ScrollView contentContainerStyle={{ padding: 16 }}><Text style={text.muted}>{error || 'Abrindo…'}</Text></ScrollView>;

  const totals = monthTotals(ledger, month);
  const accounts = ledger.accounts.filter((a) => !a.archived && a.kind === 'account');
  const cards = ledger.accounts.filter((a) => !a.archived && a.kind === 'card');

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
      <MonthPicker month={month} onChange={setMonth} />
      <Card>
        <Line label="Receitas" cents={totals.income} tone={color.good} />
        <Line label="Despesas" cents={totals.expense} tone={color.bad} />
        <Line label="Balanço do mês" cents={totals.income - totals.expense} />
      </Card>
      {accounts.length > 0 && (
        <Card>
          <Text style={text.title}>Contas</Text>
          {accounts.map((a) => <Line key={a.id} label={a.name} cents={accountBalance(ledger, a.id)} />)}
        </Card>
      )}
      {cards.length > 0 && (
        <Card>
          <Text style={text.title}>Faturas que vencem no mês</Text>
          {cards.map((a) => <Line key={a.id} label={a.name} cents={invoice(ledger, a.id, month).open} />)}
        </Card>
      )}
      {!accounts.length && !cards.length && <Text style={text.muted}>Sem dados ainda. Em Sincronizar, copie os do computador, ou crie um lançamento.</Text>}
    </ScrollView>
  );
}
