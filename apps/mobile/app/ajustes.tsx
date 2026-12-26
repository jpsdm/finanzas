import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { Alert, ScrollView, Switch, Text, View } from 'react-native';
import { AI_FEATURES, aiSettings, setAiSetting } from '@finanzas/core/features/settings';
import { formatBytes, storageUsage, type Usage } from '@finanzas/core/features/maintenance';
import { exportBackup } from '../src/backup';
import { getSyncDb, wipeDb } from '../src/db';
import { discardSiriQueue } from '../src/siri';
import { FormScreen, type FormSpec, type Values } from '../src/form-screen';
import { attempt, useData } from '../src/ledger';
import { chat, pluggyFrom, readSecrets, writeSecrets, type Secrets } from '../src/secrets';
import { color } from '../src/theme';
import { Button, Card, Header, text } from '../src/ui';

const FEATURES: Record<(typeof AI_FEATURES)[number], string> = {
  categorize: 'Categorizar as compras importadas',
  suggest: 'Sugerir a categoria ao lançar',
  budget: 'Sugerir limites de gastos',
  health: 'Analisar o score e os riscos',
};

export default function Settings() {
  const { data, reload } = useData();
  const [usage, setUsage] = useState<Usage>();
  const [secrets, setSecrets] = useState<Secrets>({});
  const [features, setFeatures] = useState<Record<string, boolean>>({});
  const [form, setForm] = useState<FormSpec>();
  const load = useCallback(async () => {
    setSecrets(await readSecrets());
    if (data) setFeatures(await aiSettings(data.db));
    setUsage(await storageUsage((await getSyncDb()).query));
  }, [data]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const edit = (title: string, note: string, fields: [keyof Secrets, string, boolean][]) =>
    setForm({
      title,
      note,
      // o que já está salvo não volta para a tela: campo vazio mantém
      fields: fields.map(([key, label, hidden]) => ({ key, label, type: hidden ? 'secret' : 'text', placeholder: secrets[key] ? 'salvo (deixe vazio para manter)' : '' })),
      save: async (v: Values) => {
        const next: Secrets = { ...(await readSecrets()) };
        for (const [key] of fields) if (String(v[key] ?? '').trim()) next[key] = String(v[key]);
        if ((next.aiKey || next.aiUrl) && !next.aiModel) throw new Error('Informe o modelo');
        await writeSecrets(next);
      },
    });

  const test = (task: () => Promise<unknown>) =>
    void attempt(
      async () => (await task(), Alert.alert('Funcionou', 'A chave foi aceita.')),
      (m) => Alert.alert('Não funcionou', m),
    );
  const erase = async (keys: (keyof Secrets)[]) => {
    const next = { ...secrets };
    for (const key of keys) delete next[key];
    await writeSecrets(next);
    await load();
  };

  const wipe = () =>
    void attempt(
      async () => {
        if ((globalThis as { finanzasSyncing?: Map<number, unknown> }).finanzasSyncing?.size) {
          throw new Error('Há uma sincronização em andamento. Tente de novo em instantes');
        }
        await discardSiriQueue();
        await wipeDb();
        await writeSecrets({});
        await reload();
        await load();
        Alert.alert('Conta limpa', 'O app está como na primeira vez.');
      },
      (m) => Alert.alert('Não deu certo', m),
    );
  const confirmWipe = () =>
    Alert.alert(
      'Apagar tudo?',
      'Lançamentos, contas, cartões, categorias, tags, bancos, preferências e as chaves salvas neste aparelho. Ele sai do pareamento: o computador mantém os dados dele, e parear de novo os traz de volta. Não dá para desfazer sem um backup.',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Exportar backup antes', onPress: () => void attempt(exportBackup, (m) => Alert.alert('Não deu certo', m)) },
        { text: 'Apagar tudo', style: 'destructive', onPress: wipe },
      ],
    );

  return (
    <View style={{ flex: 1 }}>
      <Header title="Ajustes" back />
      <ScrollView contentContainerStyle={{ padding: 14, gap: 14 }}>
        <Card>
          <Text style={text.title}>Banco direto no celular (opcional)</Text>
          <Text style={text.muted}>As chaves ficam cifradas neste aparelho. Não vão para o computador nem para o backup.</Text>
          <Text style={[text.body, secrets.pluggyId && secrets.pluggySecret ? { color: color.good } : null]}>
            {secrets.pluggyId && secrets.pluggySecret ? 'Chaves da Pluggy salvas' : 'Sem chaves da Pluggy'}
          </Text>
          <Button
            title="Informar chaves da Pluggy"
            onPress={() =>
              edit('Pluggy', 'Do painel da Pluggy, uso pessoal.', [
                ['pluggyId', 'Client ID', true],
                ['pluggySecret', 'Client Secret', true],
              ])
            }
          />
          {secrets.pluggyId && (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button title="Testar" kind="plain" onPress={() => test(async () => pluggyFrom(secrets)!.connectors())} />
              <Button title="Apagar chaves" kind="danger" onPress={() => void erase(['pluggyId', 'pluggySecret'])} />
            </View>
          )}
        </Card>
        <Card>
          <Text style={text.title}>Inteligência artificial (opcional)</Text>
          <Text style={text.muted}>Qualquer API compatível com a da OpenAI.</Text>
          <Text style={[text.body, secrets.aiModel ? { color: color.good } : null]}>{secrets.aiModel ? `Modelo: ${secrets.aiModel}` : 'Sem chave'}</Text>
          <Button
            title="Informar chave da IA"
            onPress={() =>
              edit('Inteligência artificial', 'O endereço só é preciso se não for a OpenAI.', [
                ['aiKey', 'Chave', true],
                ['aiModel', 'Modelo', false],
                ['aiUrl', 'Endereço (opcional)', false],
              ])
            }
          />
          {secrets.aiModel && (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button title="Testar" kind="plain" onPress={() => test(async () => (await chat())!('Responda {"ok":true}', 'teste'))} />
              <Button title="Apagar chave" kind="danger" onPress={() => void erase(['aiKey', 'aiModel', 'aiUrl'])} />
            </View>
          )}
          {AI_FEATURES.map((feature) => (
            <View key={feature} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <Text style={[text.body, { flex: 1 }]}>{FEATURES[feature]}</Text>
              <Switch
                value={features[feature] ?? true}
                trackColor={{ true: color.accent }}
                thumbColor="#fff"
                onValueChange={(on) => data && void setAiSetting(data.db, feature, on).then(load)}
              />
            </View>
          ))}
        </Card>
        <Card>
          <Text style={text.title}>Backup</Text>
          <Text style={text.muted}>Gera uma cópia dos dados. Para restaurar, importe no computador e sincronize.</Text>
          <Button title="Exportar backup" kind="outline" onPress={() => void attempt(exportBackup, (m) => Alert.alert('Não deu certo', m))} />
        </Card>
        {usage && (
          <Card>
            <Text style={text.title}>Armazenamento</Text>
            <Text style={text.muted}>
              O banco de dados ocupa {formatBytes(usage.totalBytes)}.{usage.estimated ? ' O tamanho por tipo é aproximado.' : ''}
            </Text>
            {usage.groups.map((g) => (
              <View key={g.label} style={{ flexDirection: 'row', gap: 10 }}>
                <Text style={[text.body, { flex: 1 }]}>{g.label}</Text>
                <Text style={text.muted}>{g.records} {g.records === 1 ? 'registro' : 'registros'}</Text>
                <Text style={[text.body, { minWidth: 64, textAlign: 'right' }]}>{formatBytes(g.bytes)}</Text>
              </View>
            ))}
          </Card>
        )}
        <Card>
          <Text style={text.title}>Limpar conta</Text>
          <Text style={text.muted}>Apaga tudo e deixa o app como na primeira vez.</Text>
          <Button title="Limpar conta" kind="danger" onPress={confirmWipe} />
        </Card>
      </ScrollView>
      {form && <FormScreen spec={form} onClose={() => setForm(undefined)} onDone={load} />}
    </View>
  );
}
