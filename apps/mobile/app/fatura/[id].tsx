import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { addMonths, formatDate, monthOf, today } from '@finanzas/core/domain/dates';
import { formatAmount, formatBRL } from '@finanzas/core/domain/money';
import { payInvoice } from '@finanzas/core/features/manage';
import { invoice } from '@finanzas/core/features/reports';
import { EntryRow } from '../../src/entry-row';
import { EntrySheet } from '../../src/entry-sheet';
import { money, FormScreen, type FormSpec, type Values } from '../../src/form-screen';
import { useData } from '../../src/ledger';
import { accountOptions } from '../../src/pickers';
import { color } from '../../src/theme';
import { Button, Card, Header, MonthStrip, text } from '../../src/ui';

export default function Invoice() {
  const id = Number(useLocalSearchParams<{ id: string }>().id);
  const { data, reload } = useData();
  const [month, setMonth] = useState(addMonths(monthOf(today()), 1));
  const [open, setOpen] = useState<number>();
  const [form, setForm] = useState<FormSpec>();
  const card = data?.ledger.accountById.get(id);
  const bill = data && card ? invoice(data.ledger, id, month) : null;

  const pay = () =>
    setForm({
      title: 'Informar pagamento',
      initial: { account: accountOptions(data!, 'account')[0]?.id ?? 0, amount: formatAmount(bill!.open), date: today() },
      fields: [
        { key: 'account', label: 'Pago com a conta', type: 'select', options: accountOptions(data!, 'account') },
        { key: 'amount', label: 'Valor', type: 'money' },
        { key: 'date', label: 'Data', type: 'date' },
      ],
      save: (v: Values) => payInvoice(data!.db, { cardId: id, accountId: Number(v.account), amountCents: money(v.amount), date: String(v.date), month }),
    });

  const line = (label: string, value: string) => (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      <Text style={text.muted}>{label}</Text>
      <Text style={text.value}>{value}</Text>
    </View>
  );

  return (
    <View style={{ flex: 1 }}>
      <Header title={card?.name ?? 'Fatura'} back />
      <MonthStrip month={month} onChange={setMonth} />
      <ScrollView contentContainerStyle={{ paddingBottom: 30 }}>
        {bill && (
          <View style={{ padding: 14 }}>
            <Card>
              <Text style={text.muted}>Em aberto</Text>
              <Text style={[text.big, { color: bill.open ? color.bad : color.good }]}>{formatBRL(bill.open)}</Text>
              {line('Total', formatBRL(bill.total))}
              {line('Pago', formatBRL(bill.paid))}
              {bill.credit > 0 && line('Crédito da anterior', formatBRL(bill.credit))}
              {bill.unlisted > 0 && line('Sem lançamento importado', formatBRL(bill.unlisted))}
              {line('Fecha em', formatDate(bill.closingDate))}
              {line('Vence em', formatDate(bill.dueDate))}
              <Button title="Informar pagamento" onPress={pay} />
            </Card>
          </View>
        )}
        {bill?.items
          .slice()
          .sort((a, b) => b.date.localeCompare(a.date))
          .map((e) => <EntryRow key={e.id} entry={e} ledger={data!.ledger} onPress={() => setOpen(e.id)} />)}
        {bill && !bill.items.length && <Text style={[text.muted, { padding: 18 }]}>Nenhum lançamento nesta fatura.</Text>}
      </ScrollView>
      {data && <EntrySheet data={data} entry={data.ledger.entries.find((e) => e.id === open)} onClose={() => setOpen(undefined)} onChange={reload} />}
      {form && <FormScreen spec={form} onClose={() => setForm(undefined)} onDone={reload} />}
    </View>
  );
}
