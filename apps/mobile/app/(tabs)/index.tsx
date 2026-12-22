import { router, useFocusEffect } from 'expo-router';
import { ChevronRight, Eye, EyeOff, HandCoins, Link as LinkIcon, PiggyBank } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { addMonths, monthOf, today } from '@finanzas/core/domain/dates';
import { formatBRL } from '@finanzas/core/domain/money';
import { accountBalance, cardAvailable, invoice } from '@finanzas/core/features/reports';
import { listShares } from '@finanzas/core/features/sharing';
import { capital, monthName } from '../../src/format';
import { useData } from '../../src/ledger';
import { color } from '../../src/theme';
import { BankBadge, Button, Card, Fab, Header, IconButton, text } from '../../src/ui';

export default function Home() {
  const [hidden, setHidden] = useState(false);
  const [owed, setOwed] = useState<number[]>([]);
  const { data, error } = useData();

  useFocusEffect(
    useCallback(() => {
      if (!data) return;
      void listShares(data.db).then((shares) => setOwed(shares.filter((x) => x.openCents > 0).map((x) => x.openCents)));
    }, [data]),
  );

  const hour = new Date().getHours();
  const header = (
    <Header
      right={
        <IconButton label="Sincronizar" style={styles.link} onPress={() => router.push('/sincronizar')}>
          <LinkIcon color={color.ink} size={20} />
        </IconButton>
      }
    >
      <Text style={text.title}>{hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite'}</Text>
    </Header>
  );
  if (!data) return <View style={{ flex: 1 }}>{header}<Text style={[text.muted, { padding: 18 }]}>{error || 'Abrindo…'}</Text></View>;

  const { ledger, logo } = data;
  const money = (cents: number) => (hidden ? 'R$ •••••' : formatBRL(cents));
  const active = ledger.accounts.filter((a) => !a.archived);
  const accounts = active.filter((a) => a.kind === 'account');
  const cards = active.filter((a) => a.kind === 'card');
  const current = monthOf(today());
  // fatura em aberto mais próxima do vencimento
  const bills = cards.map((card) => {
    const months = [-1, 0, 1, 2].map((n) => addMonths(current, n));
    const month = months.find((m) => invoice(ledger, card.id, m).open > 0 && invoice(ledger, card.id, m).dueDate >= today()) ?? months[2]!;
    return { card, ...invoice(ledger, card.id, month) };
  });
  const receivable = [
    ...ledger.entries.filter((e) => e.type === 'income' && !e.paid && ledger.accountById.get(e.accountId)?.kind === 'account' && monthOf(e.date) <= current).map((e) => e.amountCents),
    ...owed,
  ];

  return (
    <View style={{ flex: 1 }}>
      {header}
      <ScrollView contentContainerStyle={{ padding: 14, gap: 14, paddingBottom: 96 }}>
        {receivable.length > 0 && (
          <Pressable accessibilityLabel="Contas a receber" onPress={() => router.push(owed.length ? '/pessoas' : '/agenda')}>
          <Card style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={styles.round}>
              <HandCoins color={color.muted} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={text.title}>Contas a receber</Text>
              <Text style={text.muted}>
                Você tem {receivable.length} {receivable.length === 1 ? 'conta' : 'contas'} a receber no total de {money(receivable.reduce((a, b) => a + b, 0))}
              </Text>
            </View>
          </Card>
          </Pressable>
        )}
        <Pressable accessibilityLabel="Meu salário" onPress={() => router.push('/planejamento')}>
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={styles.round}>
              <PiggyBank color={color.good} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={text.title}>Meu salário</Text>
              <Text style={text.muted}>O que cada salário paga e quanto sobra</Text>
            </View>
            <ChevronRight color={color.muted} />
          </Card>
        </Pressable>
        <Card>
          <View style={styles.between}>
            <View>
              <Text style={text.muted}>Saldo geral</Text>
              <Text style={text.big}>{money(accounts.reduce((sum, a) => sum + accountBalance(ledger, a.id), 0))}</Text>
            </View>
            <IconButton label={hidden ? 'Mostrar valores' : 'Esconder valores'} onPress={() => setHidden(!hidden)}>
              {hidden ? <Eye color={color.muted} /> : <EyeOff color={color.muted} />}
            </IconButton>
          </View>
          <View style={styles.rule} />
          <Text style={text.title}>Minhas contas</Text>
          {accounts.map((a) => (
            <View key={a.id} style={styles.line}>
              <BankBadge {...logo(a)} />
              <View style={{ flex: 1 }}>
                <Text style={text.body}>{a.name}</Text>
                <Text style={text.muted}>{a.pluggyAccountId ? 'Conta conectada' : 'Conta manual'}</Text>
              </View>
              <Text style={[text.value, { color: color.info }]}>{money(accountBalance(ledger, a.id))}</Text>
            </View>
          ))}
          {!accounts.length && <Text style={text.muted}>Sem contas ainda. Toque no ícone de elo, no topo, para copiar os dados do computador.</Text>}
          <Button title="Ver contas" kind="outline" onPress={() => router.push('/cadastros/contas')} />
        </Card>
        {bills.length > 0 && (
          <Card>
            <Text style={text.muted}>Faturas de {capital(monthName(addMonths(current, 1)))}</Text>
            <Text style={[text.big, { color: color.bad }]}>{money(-bills.reduce((sum, b) => sum + b.open, 0))}</Text>
            <View style={styles.rule} />
            <Text style={text.title}>Meus cartões</Text>
            {bills.map((b) => {
              const available = cardAvailable(ledger, b.card.id);
              return (
                <View key={b.card.id} style={{ gap: 10 }}>
                  <View style={styles.line}>
                    <BankBadge {...logo(b.card)} square />
                    <View style={{ flex: 1 }}>
                      <Text style={text.body}>{b.card.name}</Text>
                      <Text style={text.muted}>{b.card.pluggyAccountId ? 'Cartão conectado' : 'Cartão manual'}</Text>
                    </View>
                  </View>
                  <View style={styles.bill}>
                    <View>
                      <Text style={text.muted}>Disponível</Text>
                      <Text style={text.value}>{available === null ? 'sem limite' : money(available)}</Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={text.muted}>
                        Fatura atual (venc. {Number(b.dueDate.slice(8))}/{Number(b.dueDate.slice(5, 7))})
                      </Text>
                      <Text style={text.value}>{money(-b.open)}</Text>
                    </View>
                  </View>
                </View>
              );
            })}
            <Button title="Ver cartões" kind="outline" onPress={() => router.push('/cadastros/cartoes')} />
          </Card>
        )}
      </ScrollView>
      <Fab />
    </View>
  );
}

const styles = StyleSheet.create({
  link: { backgroundColor: color.accentSoft, padding: 12 },
  round: { width: 52, height: 52, borderRadius: 26, backgroundColor: color.inset, alignItems: 'center', justifyContent: 'center' },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rule: { height: 1, backgroundColor: color.line },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  bill: { flexDirection: 'row', justifyContent: 'space-between', backgroundColor: color.inset, borderRadius: 24, paddingHorizontal: 20, paddingVertical: 14 },
});
