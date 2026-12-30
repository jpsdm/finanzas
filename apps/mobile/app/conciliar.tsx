import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, ScrollView, Text, View } from 'react-native';
import { formatDate, today } from '@finanzas/core/domain/dates';
import { formatBRL } from '@finanzas/core/domain/money';
import { reconcileItems, type Waiting } from '@finanzas/core/features/listing';
import { receiveShare } from '@finanzas/core/features/manage';
import { reconcile } from '@finanzas/core/features/reconciliation';
import { forgive } from '@finanzas/core/features/sharing';
import { CategoryIcon } from '../src/category-icon';
import { attempt, useData } from '../src/ledger';
import { OptionList } from '../src/pickers';
import { Button, Card, Header, Sheet, text } from '../src/ui';

type Items = Awaited<ReturnType<typeof reconcileItems>>;

export default function Reconcile() {
  const { data, reload } = useData();
  // o mesmo fim de período da lista de onde se veio
  const end = useLocalSearchParams<{ end?: string }>().end ?? `${today().slice(0, 7)}-31`;
  const [found, setFound] = useState<Items>();
  const [choosing, setChoosing] = useState<Waiting>();
  const [surplus, setSurplus] = useState<{ item: Waiting; other: number; cents: number }>();

  useFocusEffect(
    useCallback(() => {
      if (data) void reconcileItems(data.db, data.ledger, end).then(setFound);
    }, [data, end]),
  );

  async function save(item: Waiting, other: number, forgiveRest = false, coverPersonId?: number) {
    await attempt(
      () => (item.kind === 'share' ? receiveShare(data!.db, item.id, other, { forgiveRest, coverPersonId }) : reconcile(data!.db, other, item.id)),
      (m) => Alert.alert('Não deu certo', m),
    );
    await reload();
  }

  function link(item: Waiting, other: number) {
    setChoosing(undefined);
    setSurplus(undefined);
    const income = item.kind === 'share' ? found?.pools[item.pool]?.find((c) => c.id === other) : undefined;
    // sobrou: pode ter sido para inteirar outra pessoa da mesma compra
    if (income && income.cents > item.cents && item.covers?.length) {
      return setSurplus({ item, other, cents: income.cents - item.cents });
    }
    // pagamento parcial: o que fazer com o resto
    if (!income || income.cents >= item.cents) return void save(item, other);
    Alert.alert(`Faltam ${formatBRL(item.cents - income.cents)}`, 'Esse recebimento não quita a dívida toda.', [
      { text: 'Continua devendo', onPress: () => void save(item, other) },
      { text: 'Vira despesa minha', onPress: () => void save(item, other, true) },
      { text: 'Cancelar', style: 'cancel' },
    ]);
  }

  const label = (c: { description: string; date: string; cents: number }) => `${c.description} · ${formatDate(c.date)} · ${formatBRL(c.cents)}`;

  return (
    <View style={{ flex: 1 }}>
      <Header title="Para conciliar" back />
      <ScrollView contentContainerStyle={{ padding: 14, gap: 14 }}>
        {found?.items.map((item) => {
          const category = item.categoryId ? data!.ledger.categoryById.get(item.categoryId) : undefined;
          const suggestion = found.pools[item.pool]?.find((c) => c.id === item.suggestion);
          return (
            <Card key={item.key}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <CategoryIcon name={item.kind === 'share' ? 'reembolso' : category?.name} icon={item.kind === 'share' ? 'refund' : category?.icon} color={category?.color} />
                <View style={{ flex: 1 }}>
                  <Text style={text.body}>{item.title}</Text>
                  <Text style={text.muted}>
                    {item.kind === 'share' ? 'Reembolsável' : data!.ledger.accountById.get(item.accountId!)?.name} · {formatDate(item.date)}
                  </Text>
                </View>
                <Text style={text.value}>{formatBRL(item.cents)}</Text>
              </View>
              {suggestion && (
                <>
                  <Text style={text.muted}>Sugestão: {label(suggestion)}</Text>
                  <Button title="Conciliar" onPress={() => link(item, suggestion.id)} />
                </>
              )}
              <Button title="Escolher outro" kind="plain" onPress={() => setChoosing(item)} />
              {item.kind === 'share' && (
                <Button
                  title="Perdoar"
                  kind="danger"
                  onPress={() =>
                    Alert.alert('Perdoar a dívida?', item.title, [
                      { text: 'Cancelar', style: 'cancel' },
                      { text: 'Perdoar', style: 'destructive', onPress: () => void forgive(data!.db, item.id).then(reload) },
                    ])
                  }
                />
              )}
            </Card>
          );
        })}
        {found && !found.items.length && <Text style={text.muted}>Nada para conciliar. Entram aqui lançamentos manuais de contas conectadas e valores a receber.</Text>}
      </ScrollView>
      {/* uma gaveta só: no iOS uma segunda não abre enquanto a primeira fecha */}
      <Sheet visible={Boolean(choosing || surplus)} onClose={() => (setChoosing(undefined), setSurplus(undefined))}>
        {surplus ? (
          <>
            <Text style={text.title}>Sobraram {formatBRL(surplus.cents)}</Text>
            <Text style={text.muted}>Foi para inteirar a parte de alguém?</Text>
            <OptionList
              options={[{ id: 0, name: 'Não, deixar disponível' }, ...(surplus.item.covers ?? []).map((c) => ({ id: c.personId, name: `Inteirou ${c.name} (deve ${formatBRL(c.openCents)})` }))]}
              selected={[]}
              onPick={(id) => {
                setSurplus(undefined);
                void save(surplus.item, surplus.other, false, id || undefined);
              }}
            />
          </>
        ) : choosing ? (
          <>
            <Text style={text.title}>{choosing.kind === 'share' ? 'Qual recebimento?' : 'Qual lançamento do banco?'}</Text>
            <OptionList options={(found?.pools[choosing.pool] ?? []).map((c) => ({ id: c.id, name: label(c) }))} selected={[]} onPick={(id) => link(choosing, id)} />
          </>
        ) : null}
      </Sheet>
    </View>
  );
}
