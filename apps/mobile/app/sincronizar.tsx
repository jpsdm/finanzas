import { CameraView, useCameraPermissions } from 'expo-camera';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { migrations } from '@finanzas/core/db/migrations.gen';
import { forget, getPeer, pair, syncWithPeer, type Peer, type Send } from '@finanzas/core/sync/client';
import { pairingCode, parsePairing } from '@finanzas/core/sync/protocol';
import { getSyncDb } from '../src/db';
import { color } from '../src/theme';
import { Button, Card, Header, text } from '../src/ui';

const send: Send = async (url, body) => {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 60_000);
  try {
    const response = await fetch(url, { method: 'POST', body: body as unknown as BodyInit, signal: abort.signal });
    if (response.status === 403) throw new Error('O computador recusou o código. Pareie de novo');
    if (!response.ok) throw new Error(`O computador respondeu ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
  } catch (error) {
    if ((error as Error).name === 'AbortError' || /network/i.test((error as Error).message)) {
      throw new Error('Não encontrei o computador. Ele está ligado, com o finanzas aberto e na mesma rede Wi-Fi?');
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
};

export default function SyncScreen() {
  const [peer, setPeer] = useState<Peer | null>(null);
  const [scanning, setScanning] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState('');
  const [permission, requestPermission] = useCameraPermissions();

  const load = useCallback(async () => setPeer(await getPeer(await getSyncDb())), []);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  async function sync() {
    setBusy(true);
    setResult('');
    try {
      const summary = await syncWithPeer(await getSyncDb(), send, migrations.length);
      const done = summary.first ? 'Dados do computador copiados.' : `Enviadas ${summary.sent} mudanças, recebidas ${summary.received}.`;
      setResult(summary.conflicts.length ? `${done} ${summary.conflicts.length} item(ns) não puderam ser juntados.` : done);
    } catch (error) {
      setResult((error as Error).message);
    } finally {
      setBusy(false);
      await load();
    }
  }

  // o código chegou por um link (câmera do sistema): pede a mesma confirmação
  const link = useLocalSearchParams<{ host?: string; port?: string; key?: string }>();
  useEffect(() => {
    if (!link.host || !link.key) return;
    void connect(pairingCode({ host: link.host, port: Number(link.port), key: link.key }));
    router.setParams({ host: undefined, port: undefined, key: undefined });
  }, [link.host, link.key, link.port]);

  // a câmera chama várias vezes para o mesmo QR
  const reading = useRef(false);
  async function connect(value: string) {
    if (reading.current) return;
    reading.current = true;
    setScanning(false);
    let pairing: ReturnType<typeof parsePairing>;
    try {
      pairing = parsePairing(value);
    } catch (error) {
      reading.current = false;
      return Alert.alert('Código inválido', (error as Error).message);
    }
    Alert.alert('Copiar os dados do computador?', 'O que está neste celular será substituído pelos dados do computador.', [
      { text: 'Cancelar', style: 'cancel', onPress: () => void (reading.current = false) },
      {
        text: 'Copiar',
        onPress: () =>
          void (async () => {
            reading.current = false;
            await pair(await getSyncDb(), pairing);
            setCode('');
            await load();
            await sync();
          })(),
      },
    ]);
  }

  async function scan() {
    const granted = permission?.granted || (await requestPermission()).granted;
    if (granted) setScanning(true);
    else Alert.alert('Sem câmera', 'Cole o código no campo abaixo.');
  }

  return (
    <View style={{ flex: 1 }}>
      <Header title="Sincronizar" back />
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }} keyboardShouldPersistTaps="handled">
      {peer ? (
        <Card>
          <Text style={text.title}>Pareado com {peer.host}</Text>
          <Text style={text.muted}>
            {peer.lastSyncAt ? `Última sincronização: ${new Date(peer.lastSyncAt).toLocaleString('pt-BR')}` : 'Ainda não sincronizado.'}
          </Text>
          <Button title={busy ? 'Sincronizando…' : 'Sincronizar agora'} disabled={busy} onPress={() => void sync()} />
          <Button
            title="Esquecer o computador"
            kind="plain"
            disabled={busy}
            onPress={() =>
              Alert.alert('Esquecer o computador?', 'Os dados continuam no celular. Parear de novo substitui pelos do computador.', [
                { text: 'Cancelar', style: 'cancel' },
                { text: 'Esquecer', style: 'destructive', onPress: () => void (async () => { await forget(await getSyncDb()); await load(); })() },
              ])
            }
          />
        </Card>
      ) : (
        <Card>
          <Text style={text.body}>No computador, abra Configurações, Celular, e ligue a sincronização. Depois leia o código.</Text>
          <Button title="Ler o código" onPress={() => void scan()} />
          <TextInput
            style={styles.field}
            placeholder="Ou cole aqui o texto do código"
            placeholderTextColor={color.muted}
            autoCapitalize="none"
            autoCorrect={false}
            value={code}
            onChangeText={setCode}
          />
          <Button title="Parear com o texto" kind="plain" disabled={!code} onPress={() => void connect(code)} />
        </Card>
      )}
      {scanning && (
        <View style={styles.camera}>
          <CameraView style={{ flex: 1 }} barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={({ data }) => void connect(data)} />
          <Button title="Cancelar" kind="plain" onPress={() => setScanning(false)} />
        </View>
      )}
      {busy && <ActivityIndicator color={color.good} />}
      {result ? <Text style={text.body}>{result}</Text> : null}
    </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  field: { borderWidth: 1, borderColor: color.line, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, color: color.ink },
  camera: { height: 320, borderRadius: 15, overflow: 'hidden', gap: 8 },
});
