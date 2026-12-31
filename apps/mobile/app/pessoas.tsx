import { useFocusEffect } from 'expo-router';
import { ChevronDown, ChevronUp, Ellipsis, HandCoins, HeartHandshake, Scissors, Undo2, type LucideIcon } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { formatDate, today } from '@finanzas/core/domain/dates';
import { formatAmount, formatBRL } from '@finanzas/core/domain/money';
import { receiveShare } from '@finanzas/core/features/manage';
import { chargeOnly, coverOptions, forgive, incomeAvailable, listShares, settle, undoSettlements } from '@finanzas/core/features/sharing';
import { FormScreen, money, type FormSpec, type Values } from '../src/form-screen';
import { useData } from '../src/ledger';
import { accountOptions } from '../src/pickers';
import { color } from '../src/theme';
import { Button, Card, Header, IconButton, text } from '../src/ui';

type Share = Awaited<ReturnType<typeof listShares>>[number];

export default function People() {
  const { data, reload } = useData();
  const [shares, setShares] = useState<Share[]>([]);
  const [form, setForm] = useState<FormSpec>();
  const [menu, setMenu] = useState<number>();
  const [expanded, setExpanded] = useState<string[]>([]);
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
    const covers = coverOptions(shares, open);
    setForm({
      title: `Receber de ${open[0]!.person.name}`,
      submit: 'Receber',
      initial: { how: 0, amount: formatAmount(owed), date: today(), cover: 0 },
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
        ...(covers.length
          ? [
              {
                key: 'cover',
                label: 'O que passar inteira alguém?',
                type: 'select' as const,
                options: [{ id: 0, name: 'Não inteirou ninguém' }, ...covers.map((c) => ({ id: c.personId, name: `${c.name} (deve ${formatBRL(c.openCents)})` }))],
              },
            ]
          : []),
        { key: 'forgiveRest', label: 'Se não quitar tudo, o resto vira despesa minha', type: 'switch' },
      ],
      save: (v: Values) => {
        const how = Number(v.how);
        // com cobertura, o valor que veio preenchido (só a dívida) não vale: conta o que entrou
        const untouched = how < 0 && Boolean(Number(v.cover)) && money(v.amount) === owed;
        const part = { amountCents: untouched ? undefined : money(v.amount) || undefined, forgiveRest: Boolean(v.forgiveRest), coverPersonId: Number(v.cover) || undefined };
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
  const sum = (list: Share[]) => list.reduce((total, x) => total + x.openCents, 0);
  // quem ainda deve aparece primeiro
  names.sort((a, b) => sum(shares.filter((x) => x.person.name === b)) - sum(shares.filter((x) => x.person.name === a)));
  const owing = new Set(shares.filter((x) => x.openCents > 0).map((x) => x.person.name)).size;
  const act = (action: Promise<unknown>) => void action.then(load).then(reload).then(() => setMenu(undefined));

  const row = (x: Share) => {
    const open = x.openCents > 0;
    const changed = x.paidCents > 0 || x.forgivenCents > 0;
    const shown = menu === x.id;
    const share = (cents: number) => `${x.amountCents ? (cents / x.amountCents) * 100 : 0}%` as const;
    return (
      <View key={x.id} style={styles.item}>
        <Pressable accessibilityLabel={`Opções de ${x.entry.description}`} style={styles.line} onPress={() => setMenu(shown ? undefined : x.id)}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={text.body} numberOfLines={1}>
              {x.entry.description}
              {x.entry.installmentTotal ? ` (${x.entry.installmentNumber}/${x.entry.installmentTotal})` : ''}
            </Text>
            <Text style={text.muted}>{formatDate(x.entry.date)}</Text>
          </View>
          <Text style={[text.value, { color: open ? color.ink : color.good }]}>{open ? formatBRL(x.openCents) : 'Quitado'}</Text>
        </Pressable>
        {x.coveredBy.map((c) => (
          <Text key={c.name} style={text.muted}>{formatBRL(c.cents)} inteirado por {c.name}</Text>
        ))}
        {changed && (
          <>
            <View style={styles.track}>
              <View style={{ width: share(x.paidCents), backgroundColor: color.good }} />
              <View style={{ width: share(x.forgivenCents), backgroundColor: color.muted }} />
            </View>
            <Text style={text.muted}>
              {[x.paidCents > 0 && `pago ${formatBRL(x.paidCents)}`, x.forgivenCents > 0 && `perdoado ${formatBRL(x.forgivenCents)}`, `de ${formatBRL(x.amountCents)}`]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          </>
        )}
        {open && (
          <View style={styles.line}>
            <Pressable accessibilityLabel={`Receber ${x.entry.description}`} style={styles.pill} onPress={() => void receive([x])}>
              <HandCoins size={16} color={color.good} />
              <Text style={styles.pillText}>Receber</Text>
            </Pressable>
            <View style={{ flex: 1 }} />
            <IconButton label={`Mais opções de ${x.entry.description}`} onPress={() => setMenu(shown ? undefined : x.id)}>
              <Ellipsis size={22} color={color.muted} />
            </IconButton>
          </View>
        )}
        {shown && (open || changed) && (
          <View style={styles.menu}>
            {open && <Option icon={Scissors} label="Cobrar só parte" onPress={() => (setMenu(undefined), partly(x))} />}
            {open && <Option icon={HeartHandshake} label="Perdoar o restante" onPress={() => act(forgive(data!.db, x.id))} />}
            {changed && <Option icon={Undo2} label="Desfazer pagamentos e perdões" onPress={() => act(undoSettlements(data!.db, x.id))} />}
          </View>
        )}
      </View>
    );
  };

  return (
    <View style={{ flex: 1 }}>
      <Header title="Pessoas e reembolsos" back />
      <ScrollView contentContainerStyle={{ padding: 14, gap: 14 }}>
        {shares.length > 0 && (
          <Card style={{ gap: 4 }}>
            <Text style={text.muted}>A receber</Text>
            <Text style={[text.big, { fontSize: 28 }]}>{formatBRL(sum(shares.filter((x) => x.openCents > 0)))}</Text>
            <Text style={text.muted}>{owing === 0 ? 'Tudo quitado' : owing === 1 ? 'de 1 pessoa' : `de ${owing} pessoas`}</Text>
          </Card>
        )}
        {names.map((name) => {
          const all = shares.filter((x) => x.person.name === name);
          const open = all.filter((x) => x.openCents > 0);
          const settled = all.filter((x) => x.openCents <= 0).slice(-12);
          const showSettled = expanded.includes(name);
          return (
            <Card key={name} style={{ gap: 0 }}>
              <View style={styles.line}>
                <View style={styles.avatar}>
                  <Text style={styles.initial}>{name.slice(0, 1).toUpperCase()}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={text.title} numberOfLines={1}>{name}</Text>
                  <Text style={text.muted}>{open.length === 0 ? 'não deve nada' : open.length === 1 ? '1 pendência' : `${open.length} pendências`}</Text>
                </View>
                <Text style={[text.title, { color: open.length ? color.warn : color.good }]}>{formatBRL(sum(open))}</Text>
              </View>
              {open.map(row)}
              {open.length > 1 && (
                <View style={{ paddingTop: 12 }}>
                  <Button title={`Receber tudo (${formatBRL(sum(open))})`} onPress={() => void receive(open)} />
                </View>
              )}
              {settled.length > 0 && (
                <Pressable
                  accessibilityLabel={`Quitados de ${name}`}
                  style={[styles.line, styles.item]}
                  onPress={() => setExpanded(showSettled ? expanded.filter((x) => x !== name) : [...expanded, name])}
                >
                  <Text style={[text.muted, { flex: 1 }]}>{settled.length === 1 ? '1 quitado' : `${settled.length} quitados`}</Text>
                  {showSettled ? <ChevronUp size={18} color={color.muted} /> : <ChevronDown size={18} color={color.muted} />}
                </Pressable>
              )}
              {showSettled && settled.map(row)}
            </Card>
          );
        })}
        {!shares.length && <Text style={text.muted}>Ninguém te deve nada. Ao lançar uma despesa, use “Dividir e reembolsar”.</Text>}
      </ScrollView>
      {form && <FormScreen spec={form} onClose={() => setForm(undefined)} onDone={async () => (await load(), reload())} />}
    </View>
  );
}

const Option = ({ icon: Icon, label, onPress }: { icon: LucideIcon; label: string; onPress: () => void }) => (
  <Pressable accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [styles.option, pressed && { opacity: 0.6 }]} onPress={onPress}>
    <Icon size={18} color={color.muted} />
    <Text style={text.body}>{label}</Text>
  </Pressable>
);

const styles = StyleSheet.create({
  item: { gap: 8, borderTopWidth: 1, borderTopColor: color.line, paddingTop: 12, marginTop: 12 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: color.accentSoft, alignItems: 'center', justifyContent: 'center' },
  initial: { color: color.good, fontSize: 17, fontWeight: '700' },
  track: { flexDirection: 'row', height: 5, borderRadius: 3, overflow: 'hidden', backgroundColor: color.line },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 7, paddingHorizontal: 14, borderRadius: 20, backgroundColor: color.accentSoft },
  pillText: { color: color.good, fontSize: 14, fontWeight: '600' },
  menu: { borderRadius: 12, backgroundColor: color.inset, paddingHorizontal: 14 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
});
