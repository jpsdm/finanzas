import { useLocalSearchParams } from 'expo-router';
import { ScrollView, Text, View } from 'react-native';
import { formatBRL } from '@finanzas/core/domain/money';
import { categoryNamer } from '@finanzas/core/features/categories';
import { accountBalance, cardAvailable } from '@finanzas/core/features/reports';
import { CategoryIcon } from '../../src/category-icon';
import { useData } from '../../src/ledger';
import { BankBadge, Card, Header, text } from '../../src/ui';

const TITLES: Record<string, string> = { contas: 'Contas', cartoes: 'Cartões de crédito', categorias: 'Categorias', tags: 'Tags' };

export default function Registry() {
  const { tipo } = useLocalSearchParams<{ tipo: string }>();
  const { data } = useData();
  const ledger = data?.ledger;
  const rows: { key: number; icon?: React.ReactNode; name: string; detail?: string }[] = [];
  if (data && ledger) {
    if (tipo === 'contas' || tipo === 'cartoes') {
      const kind = tipo === 'contas' ? 'account' : 'card';
      for (const a of ledger.accounts.filter((a) => a.kind === kind && !a.archived)) {
        const value = kind === 'account' ? accountBalance(ledger, a.id) : cardAvailable(ledger, a.id);
        rows.push({
          key: a.id,
          icon: <BankBadge {...data.logo(a)} square={kind === 'card'} />,
          name: a.name,
          detail: value === null ? undefined : `${kind === 'account' ? 'Saldo' : 'Disponível'} ${formatBRL(value)}`,
        });
      }
    } else if (tipo === 'categorias') {
      const name = categoryNamer(ledger.categories);
      for (const c of ledger.categories.filter((c) => !c.archived).sort((a, b) => name(a).localeCompare(name(b), 'pt-BR'))) {
        rows.push({ key: c.id, icon: <CategoryIcon name={c.name} icon={c.icon} color={c.color} />, name: name(c), detail: c.type === 'income' ? 'Receita' : 'Despesa' });
      }
    } else {
      for (const t of ledger.tags) rows.push({ key: t.id, name: t.name });
    }
  }
  return (
    <View style={{ flex: 1 }}>
      <Header title={TITLES[tipo] ?? ''} back />
      <ScrollView contentContainerStyle={{ padding: 14, gap: 14 }}>
        <Card>
          {rows.map((r) => (
            <View key={r.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              {r.icon}
              <View style={{ flex: 1 }}>
                <Text style={text.body}>{r.name}</Text>
                {r.detail ? <Text style={text.muted}>{r.detail}</Text> : null}
              </View>
            </View>
          ))}
          {!rows.length && <Text style={text.muted}>Nada aqui ainda.</Text>}
        </Card>
        <Text style={text.muted}>Para criar ou editar, use o computador e sincronize.</Text>
      </ScrollView>
    </View>
  );
}
