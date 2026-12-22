import { useFocusEffect } from 'expo-router';
import { CheckCircle2, Circle, Plus, Trash2 } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { formatDate, monthOf, today } from '@finanzas/core/domain/dates';
import { formatBRL } from '@finanzas/core/domain/money';
import { removeEvent, saveEvent, setEventDone } from '@finanzas/core/features/manage';
import { agendaEventsOf } from '@finanzas/core/features/reports';
import { FormScreen, type FormSpec, type Values } from '../src/form-screen';
import { dayLabel } from '../src/format';
import { useData } from '../src/ledger';
import { color } from '../src/theme';
import { Card, Header, IconButton, MonthStrip, text } from '../src/ui';

type Event = Awaited<ReturnType<typeof agendaEventsOf>>[number];

export default function Agenda() {
  const { data } = useData();
  const [month, setMonth] = useState(monthOf(today()));
  const [events, setEvents] = useState<Event[]>([]);
  const [form, setForm] = useState<FormSpec>();
  const load = useCallback(async () => {
    if (data) setEvents(await agendaEventsOf(data.db, month));
  }, [data, month]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // compromissos e o que ainda vai vencer ou cair no mês
  const pending = (data?.ledger.entries ?? []).filter((e) => monthOf(e.date) === month && !e.paid && data!.ledger.accountById.get(e.accountId)?.kind === 'account');
  const days = [...new Set([...events.map((e) => e.date), ...pending.map((e) => e.date)])].sort();

  return (
    <View style={{ flex: 1 }}>
      <Header
        title="Agenda"
        back
        right={
          <IconButton
            label="Novo compromisso"
            onPress={() =>
              setForm({
                title: 'Novo compromisso',
                initial: { date: today() },
                fields: [
                  { key: 'title', label: 'Título', type: 'text' },
                  { key: 'date', label: 'Data', type: 'date' },
                ],
                save: (v: Values) => saveEvent(data!.db, String(v.title ?? ''), String(v.date)),
              })
            }
          >
            <Plus color={color.good} />
          </IconButton>
        }
      />
      <MonthStrip month={month} onChange={setMonth} />
      <ScrollView contentContainerStyle={{ padding: 14, gap: 14 }}>
        {days.map((day) => (
          <Card key={day}>
            <Text style={text.muted}>{dayLabel(day)}</Text>
            {events
              .filter((e) => e.date === day)
              .map((e) => (
                <View key={e.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <IconButton label={e.done ? 'Reabrir' : 'Concluir'} onPress={() => void setEventDone(data!.db, e.id, !e.done).then(load)}>
                    {e.done ? <CheckCircle2 color={color.good} /> : <Circle color={color.muted} />}
                  </IconButton>
                  <Text style={[text.body, { flex: 1 }, e.done && { textDecorationLine: 'line-through', color: color.muted }]}>{e.title}</Text>
                  <IconButton label={`Excluir ${e.title}`} onPress={() => void removeEvent(data!.db, e.id).then(load)}>
                    <Trash2 size={18} color={color.muted} />
                  </IconButton>
                </View>
              ))}
            {pending
              .filter((e) => e.date === day)
              .map((e) => (
                <View key={e.id} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
                  <Text style={[text.body, { flex: 1 }]}>{e.description}</Text>
                  <Text style={[text.value, { color: e.type === 'income' ? color.good : color.bad }]}>{formatBRL(e.amountCents)}</Text>
                </View>
              ))}
          </Card>
        ))}
        {!days.length && <Text style={text.muted}>Nada em {formatDate(`${month}-01`).slice(3)}.</Text>}
      </ScrollView>
      {form && <FormScreen spec={form} onClose={() => setForm(undefined)} onDone={load} />}
    </View>
  );
}
