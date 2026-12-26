import DateTimePicker from '@react-native-community/datetimepicker';
import { ChevronDown, X } from 'lucide-react-native';
import { useState, type ReactNode } from 'react';
import { Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatDate, today } from '@finanzas/core/domain/dates';
import { formatAmount, maskAmount, parseBRL } from '@finanzas/core/domain/money';
import { attempt } from './ledger';
import { OptionList, type Option } from './pickers';
import { color } from './theme';
import { Button, IconButton, text } from './ui';

export type Field =
  | { key: string; label: string; type: 'text' | 'secret' | 'money' | 'number'; placeholder?: string }
  | { key: string; label: string; type: 'date' }
  | { key: string; label: string; type: 'switch' }
  | { key: string; label: string; type: 'select'; options: Option[] };

export type Values = Record<string, string | number | boolean>;

export type FormSpec = {
  title: string;
  fields: Field[];
  initial?: Values;
  save: (values: Values) => Promise<unknown>;
  submit?: string;
  /** botões secundários: arquivar, excluir */
  extra?: {
    title: string;
    danger?: boolean;
    confirm?: string;
    run?: () => Promise<unknown>;
    /** em vez de um só "confirmar": a pergunta com duas saídas */
    choices?: { title: string; run: () => Promise<unknown> }[];
  }[];
  note?: string;
  /** depois de salvar e fechar: abre o próximo passo */
  then?: () => void;
};

export const money = (v: unknown) => (v ? parseBRL(String(v)) : 0);
export const centsText = (cents?: number | null) => (cents ? formatAmount(cents) : '');

export const toDate = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export function DateField({ value, onChange, children }: { value: string; onChange: (date: string) => void; children: (open: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {children(() => setOpen(!open))}
      {open && (
        <DateTimePicker
          value={new Date(`${value || today()}T12:00:00`)}
          mode="date"
          themeVariant="dark"
          display={Platform.OS === 'ios' ? 'inline' : 'default'}
          onChange={(event, picked) => {
            setOpen(false);
            if (event.type === 'set' && picked) onChange(toDate(picked));
          }}
        />
      )}
    </>
  );
}

/** Formulário em tela cheia. As listas abrem dentro dele: no iPhone não se empilha um modal sobre outro. */
export function FormScreen({ spec, onClose, onDone }: { spec: FormSpec; onClose: () => void; onDone: () => unknown }) {
  const { top, bottom } = useSafeAreaInsets();
  const [values, setValues] = useState<Values>(spec.initial ?? {});
  const [open, setOpen] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key: string, value: string | number | boolean) => setValues((all) => ({ ...all, [key]: value }));

  async function run(task: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    const ok = await attempt(task, (message) => Alert.alert('Não deu certo', message));
    setBusy(false);
    if (ok) {
      onClose();
      await onDone();
      spec.then?.();
    }
  }

  const input = (f: Field) => {
    const value = values[f.key];
    if (f.type === 'switch') return <Switch accessibilityLabel={f.label} value={Boolean(value)} onValueChange={(v) => set(f.key, v)} trackColor={{ true: color.accent }} thumbColor="#fff" />;
    if (f.type === 'date') {
      return (
        <DateField value={String(value ?? '')} onChange={(d) => set(f.key, d)}>
          {(show) => (
            <Pressable accessibilityLabel={f.label} style={styles.box} onPress={show}>
              <Text style={text.body}>{value ? formatDate(String(value)) : 'Escolher'}</Text>
            </Pressable>
          )}
        </DateField>
      );
    }
    if (f.type === 'select') {
      const current = f.options.find((o) => o.id === value);
      return (
        <>
          <Pressable accessibilityLabel={f.label} style={[styles.box, styles.select]} onPress={() => setOpen(open === f.key ? '' : f.key)}>
            {current?.icon}
            <Text style={[text.body, { flex: 1 }]}>{current?.name ?? 'Escolher'}</Text>
            <ChevronDown size={18} color={color.muted} />
          </Pressable>
          {open === f.key && (
            <View style={{ maxHeight: 280 }}>
              <OptionList options={f.options} selected={[Number(value)]} onPick={(id) => (set(f.key, id), setOpen(''))} />
            </View>
          )}
        </>
      );
    }
    return (
      <TextInput
        accessibilityLabel={f.label}
        style={[styles.box, { color: color.ink, fontSize: 15 }]}
        placeholder={f.placeholder ?? (f.type === 'money' ? '0,00' : '')}
        placeholderTextColor={color.muted}
        secureTextEntry={f.type === 'secret'}
        autoCapitalize={f.type === 'secret' ? 'none' : 'sentences'}
        autoCorrect={f.type !== 'secret'}
        keyboardType={f.type === 'money' || f.type === 'number' ? 'number-pad' : 'default'}
        value={String(value ?? '')}
        onChangeText={(next) => set(f.key, f.type === 'money' ? maskAmount(next, next.length < String(value ?? '').length) : next)}
      />
    );
  };

  return (
    <Modal visible animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: color.panel }}>
        <View style={[styles.head, { paddingTop: top + 8 }]}>
          <IconButton label="Fechar" onPress={onClose}>
            <X color={color.ink} />
          </IconButton>
          <Text style={[text.title, { flex: 1 }]}>{spec.title}</Text>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 18, gap: 16, paddingBottom: bottom + 30 }}>
          {spec.note ? <Text style={text.muted}>{spec.note}</Text> : null}
          {spec.fields.map((f) => (
            <View key={f.key} style={f.type === 'switch' ? styles.row : { gap: 6 }}>
              {/* sem flex, um rótulo longo empurra o interruptor para fora da tela no iPhone */}
              <Text style={f.type === 'switch' ? [text.body, { flex: 1 }] : text.muted}>{f.label}</Text>
              {input(f)}
            </View>
          ))}
          <Button title={busy ? 'Aguarde…' : (spec.submit ?? 'Salvar')} disabled={busy} onPress={() => void run(() => spec.save(values))} />
          {spec.extra?.map((e) => (
            <Button
              key={e.title}
              title={e.title}
              kind={e.danger ? 'danger' : 'plain'}
              disabled={busy}
              onPress={() => {
                const choices = e.choices ?? [{ title: e.title, run: e.run! }];
                if (!e.confirm) return void run(e.run!);
                Alert.alert(e.title, e.confirm, [
                  { text: 'Cancelar', style: 'cancel' },
                  ...choices.map((c, i) => ({ text: c.title, style: i === choices.length - 1 ? ('destructive' as const) : ('default' as const), onPress: () => void run(c.run) })),
                ]);
              }}
            />
          ))}
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: color.line },
  box: { borderWidth: 1, borderColor: color.line, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 13 },
  select: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
});
