import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { formatDate, today } from '@finanzas/core/domain/dates';
import { formatBRL } from '@finanzas/core/domain/money';
import { createSalary, loadPlan, moveToSalary, setSalary, type Plan } from '@finanzas/core/features/planning';
import { FormScreen, money, type FormSpec, type Values } from '../src/form-screen';
import { useData } from '../src/ledger';
import { accountOptions } from '../src/pickers';
import { color } from '../src/theme';
import { Button, Card, Header, text } from '../src/ui';

/** Cada salário abre um ciclo; o que vence dentro dele é pago com aquele dinheiro. */
export default function Planning() {
  const { data, reload } = useData();
  const [plan, setPlan] = useState<Plan>();
  const [form, setForm] = useState<FormSpec>();
  const load = useCallback(async () => {
    if (data) setPlan(await loadPlan(data.db, data.ledger, today()));
  }, [data]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const newSalary = () =>
    setForm({
      title: 'Meu salário',
      initial: { date: today(), account: accountOptions(data!, 'account')[0]?.id ?? 0 },
      fields: [
        { key: 'amount', label: 'Valor líquido', type: 'money' },
        { key: 'date', label: 'Próximo recebimento', type: 'date' },
        { key: 'account', label: 'Cai na conta', type: 'select', options: accountOptions(data!, 'account') },
      ],
      save: async (v: Values) => {
        if (!(money(v.amount) > 0)) throw new Error('Informe o valor do salário');
        await createSalary(data!.db, { amountCents: money(v.amount), date: String(v.date), accountId: Number(v.account) });
      },
    });

  const chooseSalary = () =>
    setForm({
      title: 'Qual receita é o salário?',
      fields: [{ key: 'rule', label: 'Receita fixa', type: 'select', options: plan!.incomeRecurrences.map((r) => ({ id: r.id, name: `${r.description} · ${formatBRL(r.amountCents)}` })) }],
      initial: { rule: plan!.incomeRecurrences.find((r) => r.salary)?.id ?? 0 },
      save: (v: Values) => setSalary(data!.db, Number(v.rule)),
    });

  const move = (entryId: number, current: number, label: string) =>
    setForm({
      title: label,
      initial: { salary: current },
      fields: [
        {
          key: 'salary',
          label: 'Pagar com qual salário',
          type: 'select',
          options: [{ id: 0, name: 'O do ciclo da data' }, ...plan!.cycles.flatMap((c) => (c.salary ? [{ id: c.salary.id, name: `Salário de ${formatDate(c.salary.date)}` }] : []))],
        },
      ],
      save: (v: Values) => moveToSalary(data!.db, entryId, Number(v.salary) || null),
    });

  return (
    <View style={{ flex: 1 }}>
      <Header title="Meu salário" back />
      <ScrollView contentContainerStyle={{ padding: 14, gap: 14 }}>
        {plan && !plan.hasSalary && <Text style={text.muted}>Diga qual é o seu salário para ver o que cada um paga.</Text>}
        {plan && (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button title={plan.hasSalary ? 'Novo salário' : 'Cadastrar salário'} onPress={newSalary} />
            {plan.incomeRecurrences.length > 0 && <Button title="Usar receita fixa" kind="plain" onPress={chooseSalary} />}
          </View>
        )}
        {plan?.alreadyInBank ? <Text style={[text.muted, { color: color.warn }]}>{plan.alreadyInBank} previsto(s) parecem já estar no extrato: concilie para não contar duas vezes.</Text> : null}
        {plan?.lateInvoices.map((b) => (
          <Text key={`${b.cardId}-${b.month}`} style={[text.muted, { color: color.bad }]}>
            {b.label} venceu em {formatDate(b.date)} com {formatBRL(b.cents)} em aberto.
          </Text>
        ))}
        {plan?.hasSalary &&
          plan.cycles.map((c, i) => (
            <Card key={c.start}>
              <Text style={text.title}>
                {formatDate(c.start)} a {formatDate(c.end)}
              </Text>
              <Text style={text.muted}>{c.salary ? `${c.salary.label}: ${formatBRL(c.salary.cents)}${c.salary.paid ? ' (recebido)' : ''}` : 'Antes do próximo salário'}</Text>
              <Text style={[text.big, { color: c.accumulatedCents < 0 ? color.bad : color.good }]}>{formatBRL(c.accumulatedCents)}</Text>
              <Text style={text.muted}>sobra ao fim do ciclo</Text>
              {c.reserveCents ? (
                <Text style={text.muted}>
                  Gastando até os limites ({formatBRL(c.reserveCents)}): {formatBRL(c.accumulatedReservedCents!)}
                </Text>
              ) : null}
              {c.shortOn && <Text style={[text.muted, { color: color.bad }]}>Falta dinheiro a partir de {formatDate(c.shortOn)}</Text>}
              {c.lines.map((l) => (
                <Pressable
                  key={l.key}
                  disabled={!l.entryId}
                  onPress={() => move(l.entryId!, l.moved ? (plan.cycles[i]!.salary?.id ?? 0) : 0, l.label)}
                  style={{ flexDirection: 'row', gap: 10, borderTopWidth: 1, borderTopColor: color.line, paddingTop: 10 }}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={text.body}>{l.label}</Text>
                    <Text style={[text.muted, l.overdue && { color: color.bad }]}>
                      {l.overdue ? 'venceu ' : ''}
                      {formatDate(l.date)}
                      {l.moved ? ' · movida' : ''}
                      {l.note ? ` · ${l.note}` : ''}
                    </Text>
                  </View>
                  <Text style={[text.value, l.cents > 0 && { color: color.good }]}>{formatBRL(l.cents)}</Text>
                </Pressable>
              ))}
            </Card>
          ))}
      </ScrollView>
      {form && <FormScreen spec={form} onClose={() => setForm(undefined)} onDone={async () => (await load(), reload())} />}
    </View>
  );
}
