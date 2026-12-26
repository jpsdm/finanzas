import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { formatDate, today } from '@finanzas/core/domain/dates';
import { formatAmount, formatBRL } from '@finanzas/core/domain/money';
import { receiveShare } from '@finanzas/core/features/manage';
import { chargeOnly, forgive, incomeAvailable, listShares, settle, undoSettlements } from '@finanzas/core/features/sharing';
import { FormScreen, money, type FormSpec, type Values } from '../src/form-screen';
import { useData } from '../src/ledger';
import { accountOptions } from '../src/pickers';
import { color } from '../src/theme';
import { Button, Card, Header, text } from '../src/ui';

type Share = Awaited<ReturnType<typeof listShares>>[number];

export default function People() {
  const { data, reload } = useData();
  const [shares, setShares] = useState<Share[]>([]);
  const [form, setForm] = useState<FormSpec>();
  const load = useCallback(async () => {
    if (data) setShares(await listShares(data.db));
  }, [data]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  async function receive(open: Share[]) {
    const { db } = data!;
    const incomes = (await incomeAvailable(db)).filter((e) => e.paid);
    const accounts = accountOptions(data!, 'account');
    const owed = open.reduce((sum, x) => sum + x.openCents, 0);
    setForm({
      title: `Receber de ${open[0]!.person.name}`,
      submit: 'Receber',
      initial: { how: 0, amount: formatAmount(owed), date: today() },
      fields: [
        {
          key: 'how',
          label: 'Como recebeu',
          type: 'select',
          // positivo: conta onde entra; negativo: recebimento que já está no extrato
          options: [{ id: 0, name: 'Em dinheiro' }, ...accounts.map((a) => ({ ...a, name: `Entrou em ${a.name}` })), ...incomes.map((i) => ({ id: -i.id, name: `${i.description} · ${formatDate(i.date)} · ${formatBRL(i.availableCents)}` }))],
        },
        { key: 'amount', label: 'Valor', type: 'money' },
        { key: 'date', label: 'Data', type: 'date' },
        { key: 'forgiveRest', label: 'Se não quitar tudo, o resto vira despesa minha', type: 'switch' },
      ],
      save: (v: Values) => {
        const how = Number(v.how);
        const part = { amountCents: money(v.amount) || undefined, forgiveRest: Boolean(v.forgiveRest) };
        if (how < 0 && open.length === 1) return receiveShare(db, open[0]!.id, -how, part);
        return settle(db, { ...part, shareIds: open.map((x) => x.id), incomeEntryId: how < 0 ? -how : null, accountId: how > 0 ? how : null, date: String(v.date) });
      },
    });
  }

  function partly(x: Share) {
    setForm({
      title: 'Cobrar só parte',
      note: `${x.person.name} deve ${formatBRL(x.openCents)} de ${x.entry.description}. O que você não cobrar vira despesa sua.`,
      initial: { keep: formatAmount(Math.round(x.openCents / 2)) },
      fields: [{ key: 'keep', label: 'Vou cobrar', type: 'money' }],
      save: (v: Values) => chargeOnly(data!.db, x.id, money(v.keep)),
    });
  }

  const names = [...new Set(shares.map((x) => x.person.name))];
  return (
    <View style={{ flex: 1 }}>
      <Header title="Pessoas e reembolsos" back />
      <ScrollView contentContainerStyle={{ padding: 14, gap: 14 }}>
        {names.map((name) => {
          const all = shares.filter((x) => x.person.name === name);
          const open = all.filter((x) => x.openCents > 0);
          return (
            <Card key={name}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={text.title}>{name}</Text>
                <Text style={[text.value, { color: open.length ? color.warn : color.good }]}>{formatBRL(open.reduce((s, x) => s + x.openCents, 0))}</Text>
              </View>
              {all.slice(-12).map((x) => (
                <View key={x.id} style={{ gap: 6, borderTopWidth: 1, borderTopColor: color.line, paddingTop: 10 }}>
                  <Text style={text.body}>
                    {x.entry.description}
                    {x.entry.installmentTotal ? ` (${x.entry.installmentNumber}/${x.entry.installmentTotal})` : ''}
                  </Text>
                  <Text style={text.muted}>
                    {formatDate(x.entry.date)} · {x.openCents > 0 ? `deve ${formatBRL(x.openCents)}` : 'quitado'}
                    {x.paidCents > 0 ? ` · pago ${formatBRL(x.paidCents)}` : ''}
                    {x.forgivenCents > 0 ? ` · perdoado ${formatBRL(x.forgivenCents)}` : ''}
                  </Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {x.openCents > 0 && (
                      <>
                        <Button title="Receber" kind="outline" onPress={() => void receive([x])} />
                        <Button title="Cobrar só parte" kind="plain" onPress={() => partly(x)} />
                        <Button title="Perdoar" kind="plain" onPress={() => void forgive(data!.db, x.id).then(load).then(reload)} />
                      </>
                    )}
                    {(x.paidCents > 0 || x.forgivenCents > 0) && (
                      <Button title="Desfazer" kind="plain" onPress={() => void undoSettlements(data!.db, x.id).then(load).then(reload)} />
                    )}
                  </View>
                </View>
              ))}
              {open.length > 1 && <Button title="Receber tudo" onPress={() => void receive(open)} />}
            </Card>
          );
        })}
        {!shares.length && <Text style={text.muted}>Ninguém te deve nada. Ao lançar uma despesa, use “Dividir e reembolsar”.</Text>}
      </ScrollView>
      {form && <FormScreen spec={form} onClose={() => setForm(undefined)} onDone={async () => (await load(), reload())} />}
    </View>
  );
}
