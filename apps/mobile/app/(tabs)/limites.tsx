import { router } from 'expo-router';
import { Plus } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { monthOf, today } from '@finanzas/core/domain/dates';
import { formatBRL } from '@finanzas/core/domain/money';
import { aiSettings } from '@finanzas/core/features/settings';
import { copyBudgets } from '@finanzas/core/features/reports';
import { goalForm, limitForm } from '../../src/budgets';
import { CategoryIcon } from '../../src/category-icon';
import { FormScreen, type FormSpec } from '../../src/form-screen';
import { attempt, useData } from '../../src/ledger';
import { Comparison, LimitBar, useLimits } from '../../src/limits';
import { color } from '../../src/theme';
import { Button, Card, Header, IconButton, MonthStrip, text } from '../../src/ui';

export default function Limits() {
  const [month, setMonth] = useState(monthOf(today()));
  const { data, reload } = useData();
  const [form, setForm] = useState<FormSpec>();
  const limits = useLimits(data, month);
  const [suggest, setSuggest] = useState(false);
  useEffect(() => {
    if (data) void aiSettings(data.db).then((ai) => setSuggest(ai.budget));
  }, [data]);
  const left = limits.reduce((sum, l) => sum + l.limitCents - l.spentCents, 0);

  return (
    <View style={{ flex: 1 }}>
      <Header
        title="Limites de gastos"
        right={
          data && (
            <IconButton label="Novo limite" onPress={() => setForm(limitForm(data, month))}>
              <Plus color={color.good} />
            </IconButton>
          )
        }
      />
      <MonthStrip month={month} onChange={setMonth} />
      <ScrollView contentContainerStyle={{ padding: 14, gap: 14 }}>
        {limits.map((l) => (
          <Pressable key={l.category.id} onLongPress={() => setForm(limitForm(data!, month, l.category.id, l.limitCents))} onPress={() => router.push({ pathname: '/limite/[id]', params: { id: l.category.id, month } })}>
            <Card style={{ flexDirection: 'row', gap: 16 }}>
              <View style={{ flex: 1, gap: 10 }}>
                <View style={styles.title}>
                  <CategoryIcon name={l.category.name} icon={l.category.icon} color={l.category.color} size={34} />
                  <Text style={text.body}>{l.category.name}</Text>
                </View>
                <Text style={text.muted}>{l.spentCents > l.limitCents ? 'Limite de gasto excedido' : 'Disponível'}</Text>
                <Text>
                  <Text style={[text.big, { color: l.spentCents > l.limitCents ? color.bad : color.ink }]}>{formatBRL(l.limitCents - l.spentCents)}</Text>
                  <Text style={text.muted}> / {formatBRL(l.limitCents)}</Text>
                </Text>
                <Comparison limit={l} month={month} />
              </View>
              <LimitBar limit={l} />
            </Card>
          </Pressable>
        ))}
        {!limits.length && <Text style={text.muted}>Nenhum limite neste mês.</Text>}
        {data && (
          <>
            <Button
              title="Copiar do mês anterior"
              kind="plain"
              onPress={() =>
                void attempt(
                  async () => {
                    if (!(await copyBudgets(data.db, month))) Alert.alert('Nada para copiar');
                  },
                  (m) => Alert.alert('Não deu certo', m),
                ).then(reload)
              }
            />
            {suggest && <Button title="Sugerir com IA" kind="outline" onPress={() => setForm(goalForm(data, month, setForm))} />}
          </>
        )}
      </ScrollView>
      {limits.length > 0 && (
        <View style={styles.footer}>
          <Text style={text.muted}>Total disponível</Text>
          <Text style={[text.value, { color: left < 0 ? color.bad : color.good, fontWeight: '700' }]}>{formatBRL(left)}</Text>
        </View>
      )}
      {form && <FormScreen key={form.title} spec={form} onClose={() => setForm(undefined)} onDone={reload} />}
    </View>
  );
}

const styles = StyleSheet.create({
  title: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: color.line },
  footer: { flexDirection: 'row', gap: 8, padding: 18, backgroundColor: color.panel, borderTopWidth: 1, borderTopColor: color.line },
});
