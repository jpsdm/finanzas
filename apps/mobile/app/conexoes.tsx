import { router } from 'expo-router';
import { Plus } from 'lucide-react-native';
import { useState, useCallback } from 'react';
import { useFocusEffect } from 'expo-router';
import { Alert, ScrollView, Text, View } from 'react-native';
import { BANKS } from '@finanzas/core/domain/banks';
import * as s from '@finanzas/core/db/schema';
import { connectionFor, removeConnection } from '@finanzas/core/features/manage';
import { bankFields, syncConnection, syncMessage } from '@finanzas/core/features/sync';
import { eq } from 'drizzle-orm';
import { FormScreen, type FormSpec, type Values } from '../src/form-screen';
import { attempt, useData } from '../src/ledger';
import { classifier, pluggyFrom, readSecrets } from '../src/secrets';
import { color } from '../src/theme';
import { Button, Card, Header, IconButton, text } from '../src/ui';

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
        {data?.connections.map((c) => (
          <Card key={c.id}>
            <Text style={text.title}>{c.bankName ?? c.name}</Text>
            <Text style={text.muted}>{c.lastSyncAt ? `Última: ${new Date(c.lastSyncAt).toLocaleString('pt-BR')}` : 'Ainda não sincronizada'}</Text>
            {c.lastError ? <Text style={[text.muted, { color: color.bad }]}>{c.lastError}</Text> : null}
            <Button title={busy === c.id ? 'Sincronizando…' : 'Sincronizar'} disabled={busy > 0 || !ready} onPress={() => void sync(c.id)} />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button
                title="Pedir atualização"
                kind="plain"
                disabled={!ready}
                onPress={() =>
                  void attempt(
                    async () => (await (await client()).refresh(c.itemId), setResult('Atualização pedida ao banco. Sincronize em alguns minutos.')),
                    (m) => Alert.alert('Não deu certo', m),
                  )
                }
              />
              <Button
                title="Trocar banco"
                kind="plain"
                onPress={() =>
                  setForm({
                    title: 'Qual é este banco?',
                    initial: { bank: BANKS.findIndex((b) => b.name === c.bankName) + 1 },
                    fields: [{ key: 'bank', label: 'Banco', type: 'select', options: [{ id: 0, name: 'Detectar sozinho' }, ...BANKS.map((b, i) => ({ id: i + 1, name: b.name }))] }],
                    save: async (v: Values) => {
                      const name = BANKS[Number(v.bank) - 1]?.name ?? '';
                      const pluggy = pluggyFrom(await readSecrets());
                      const fields = name && pluggy ? await bankFields(pluggy, name) : { bankName: name || null, bankLogo: null, bankColor: null };
                      await data.db.update(s.connections).set({ ...fields, bankLocked: Boolean(name) }).where(eq(s.connections.id, c.id));
                    },
                  })
                }
              />
            </View>
            <Button
              title="Remover conexão"
              kind="danger"
              onPress={() =>
                Alert.alert('Remover a conexão?', 'Contas e lançamentos importados continuam no app.', [
                  { text: 'Cancelar', style: 'cancel' },
                  { text: 'Remover', style: 'destructive', onPress: () => void removeConnection(data.db, c.id).then(reload) },
                ])
              }
            />
          </Card>
        ))}
        {data && !data.connections.length && <Text style={text.muted}>Nenhum banco conectado.</Text>}
      </ScrollView>
      {form && <FormScreen spec={form} onClose={() => setForm(undefined)} onDone={reload} />}
    </View>
  );
}
