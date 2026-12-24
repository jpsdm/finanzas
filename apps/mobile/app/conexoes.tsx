import { router } from 'expo-router';
import { CircleCheck, Pencil, Plus, Trash2, TriangleAlert } from 'lucide-react-native';
import { useState, useCallback } from 'react';
import { useFocusEffect } from 'expo-router';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BANKS } from '@finanzas/core/domain/banks';
import { attempts, nextSyncAt } from '@finanzas/core/features/auto-sync';
import * as s from '@finanzas/core/db/schema';
import { connectionFor, removeConnection } from '@finanzas/core/features/manage';
import { bankFields, syncConnection, syncMessage } from '@finanzas/core/features/sync';
import { eq } from 'drizzle-orm';
import { FormScreen, type FormSpec, type Values } from '../src/form-screen';
import { attempt, useData, type Data } from '../src/ledger';
import { classifier, pluggyFrom, readSecrets } from '../src/secrets';
import { color } from '../src/theme';
import { BankBadge, Button, Card, Header, IconButton, text } from '../src/ui';

const when = (time: number) => new Date(time).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

export default function Connections() {
  const { data, reload } = useData();
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(0);
  const [result, setResult] = useState('');
  const [form, setForm] = useState<FormSpec>();
  useFocusEffect(
    useCallback(() => {
      void readSecrets().then((keys) => setReady(Boolean(pluggyFrom(keys))));
    }, []),
  );

  const client = async () => {
    const found = pluggyFrom(await readSecrets());
    if (!found) throw new Error('Informe o Client ID e o Client Secret em Ajustes');
    return found;
  };
  const sync = async (id: number) => {
    setBusy(id);
    setResult('');
    await attempt(
      async () => setResult(syncMessage(await syncConnection(data!.db, await client(), id, undefined, await classifier()))),
      (m) => Alert.alert('Não deu certo', m),
    );
    setBusy(0);
    await reload();
  };

  const add = () =>
    setForm({
      title: 'Conectar banco',
      note: 'Conecte o banco em meu.pluggy.ai e cole aqui o itemId.',
      submit: 'Conectar',
      fields: [{ key: 'item', label: 'itemId', type: 'text' }],
      save: async (v: Values) => {
        const pluggy = await client();
        const connection = await connectionFor(data!.db, String(v.item ?? ''));
        setResult(syncMessage(await syncConnection(data!.db, pluggy, connection.id, undefined, await classifier())));
      },
    });

  const chooseBank = (c: Data['connections'][number]) =>
    setForm({
      title: 'Qual é este banco?',
      initial: { bank: BANKS.findIndex((b) => b.name === c.bankName) + 1 },
      fields: [{ key: 'bank', label: 'Banco', type: 'select', options: [{ id: 0, name: 'Detectar sozinho' }, ...BANKS.map((b, i) => ({ id: i + 1, name: b.name }))] }],
      save: async (v: Values) => {
        const name = BANKS[Number(v.bank) - 1]?.name ?? '';
        const pluggy = pluggyFrom(await readSecrets());
        const fields = name && pluggy ? await bankFields(pluggy, name) : { bankName: name || null, bankLogo: null, bankColor: null };
        await data!.db.update(s.connections).set({ ...fields, bankLocked: Boolean(name) }).where(eq(s.connections.id, c.id));
      },
    });

  return (
    <View style={{ flex: 1 }}>
      <Header
        title="Conexões"
        back
        right={
          <IconButton label="Conectar banco" onPress={add}>
            <Plus color={color.good} />
          </IconButton>
        }
      />
      <ScrollView contentContainerStyle={{ padding: 14, gap: 14 }}>
        {!ready && (
          <Card>
            <Text style={text.body}>Para buscar o banco direto do celular, informe as suas chaves da Pluggy. É opcional: sem elas, os dados chegam pela sincronização.</Text>
            <Button title="Informar chaves" onPress={() => router.push('/ajustes')} />
          </Card>
        )}
        {result ? <Text style={[text.body, { color: color.good }]}>{result}</Text> : null}
        {data?.connections.map((c) => {
          const own = data.ledger.accounts.filter((a) => a.connectionId === c.id);
          const title = c.bankName ?? c.name;
          const badge = own[0] ? data.logo(own[0]) : { logo: c.bankLogo, color: c.bankColor ?? '#6f6e6a', connected: false, title };
          const next = nextSyncAt(c, attempts.get(c.id));
          return (
            <View key={c.id} style={styles.connection}>
              <View style={styles.row}>
                <BankBadge {...badge} connected={false} title={title} size={42} />
                <View style={{ flex: 1 }}>
                  <Pressable accessibilityLabel={`Escolher o banco de ${title}`} hitSlop={8} style={styles.name} onPress={() => chooseBank(c)}>
                    <Text style={text.title} numberOfLines={1}>{title}</Text>
                    <Pencil size={14} color={color.muted} />
                  </Pressable>
                  <Text style={text.muted} numberOfLines={1}>{own.map((a) => a.name).join(', ') || 'Sem contas ainda'}</Text>
                </View>
              </View>
              <View style={styles.badge}>
                {c.lastError ? <TriangleAlert size={14} color={color.bad} /> : <CircleCheck size={14} color={color.good} />}
                <Text style={[text.muted, { color: c.lastError ? color.bad : color.ink }]}>{c.lastError ? 'Com erro' : c.lastSyncAt ? 'Tudo atualizado' : 'Nunca sincronizado'}</Text>
              </View>
              {c.lastError ? <Text style={[text.muted, { color: color.bad }]}>{c.lastError}</Text> : null}
              <View style={{ gap: 4 }}>
                {[
                  ['Última sincronização', c.lastSyncAt ? when(Date.parse(c.lastSyncAt)) : 'nunca'],
                  ['Próxima automática', !ready ? 'desligada' : next <= Date.now() ? 'em instantes' : when(next)],
                ].map(([label, value]) => (
                  <View key={label} style={styles.line}>
                    <Text style={text.muted}>{label}</Text>
                    <Text style={text.muted}>{value}</Text>
                  </View>
                ))}
              </View>
              <View style={styles.row}>
                <Button
                  title="Ver carteiras"
                  kind="outline"
                  onPress={() => router.push({ pathname: '/cadastros/[tipo]', params: { tipo: own[0]?.kind === 'card' ? 'cartoes' : 'contas' } })}
                />
                <Button title={busy === c.id ? 'Sincronizando…' : 'Sincronizar'} kind="plain" disabled={busy > 0 || !ready} onPress={() => void sync(c.id)} />
                <IconButton
                  label={`Remover a conexão ${title}`}
                  style={{ marginLeft: 'auto' }}
                  onPress={() =>
                    Alert.alert('Remover a conexão?', 'O banco deixa de sincronizar. Os lançamentos já importados continuam no app.', [
                      { text: 'Cancelar', style: 'cancel' },
                      { text: 'Remover', style: 'destructive', onPress: () => void removeConnection(data.db, c.id).then(reload) },
                    ])
                  }
                >
                  <Trash2 size={18} color={color.muted} />
                </IconButton>
              </View>
              <Pressable
                accessibilityRole="button"
                disabled={!ready}
                onPress={() =>
                  void attempt(
                    async () => (await (await client()).refresh(c.itemId), setResult('Atualização pedida ao banco. Sincronize em alguns minutos.')),
                    (m) => Alert.alert('Não deu certo', m),
                  )
                }
              >
                <Text style={[text.muted, !ready && { opacity: 0.5 }]}>Forçar atualização no banco</Text>
              </Pressable>
            </View>
          );
        })}
        {data && (
          <View style={styles.add}>
            {!data.connections.length && <Text style={text.muted}>Nenhum banco conectado.</Text>}
            <Button title="Conectar novo banco" onPress={add} />
          </View>
        )}
      </ScrollView>
      {form && <FormScreen spec={form} onClose={() => setForm(undefined)} onDone={reload} />}
    </View>
  );
}

const styles = StyleSheet.create({
  connection: { backgroundColor: color.panel, borderRadius: 16, borderWidth: 1, borderColor: color.line, padding: 18, gap: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  name: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  badge: { flexDirection: 'row', alignSelf: 'flex-start', alignItems: 'center', gap: 6, backgroundColor: color.inset, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  add: { borderWidth: 1, borderColor: color.line, borderStyle: 'dashed', borderRadius: 16, padding: 24, gap: 12, alignItems: 'center' },
});
