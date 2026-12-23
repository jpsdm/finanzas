import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { Alert, ScrollView, Switch, Text, View } from 'react-native';
import { AI_FEATURES, aiSettings, setAiSetting } from '@finanzas/core/features/settings';
import { exportBackup } from '../src/backup';
import { FormScreen, type FormSpec, type Values } from '../src/form-screen';
import { attempt, useData } from '../src/ledger';
import { chat, pluggyFrom, readSecrets, writeSecrets, type Secrets } from '../src/secrets';
import { color } from '../src/theme';
import { Button, Card, Header, text } from '../src/ui';

const FEATURES: Record<(typeof AI_FEATURES)[number], string> = {
  categorize: 'Categorizar as compras importadas',
  suggest: 'Sugerir a categoria ao lançar',
  budget: 'Sugerir limites de gastos',
};

export default function Settings() {
  const { data } = useData();
  const [secrets, setSecrets] = useState<Secrets>({});
  const [features, setFeatures] = useState<Record<string, boolean>>({});
  const [form, setForm] = useState<FormSpec>();
  const load = useCallback(async () => {
    setSecrets(await readSecrets());
    if (data) setFeatures(await aiSettings(data.db));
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
      </ScrollView>
      {form && <FormScreen spec={form} onClose={() => setForm(undefined)} onDone={load} />}
    </View>
  );
}
