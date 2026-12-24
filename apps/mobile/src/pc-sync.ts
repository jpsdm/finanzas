/** A sincronização com o computador: pelo botão, ou quando o computador pede. */
import * as Device from 'expo-device';
import * as Network from 'expo-network';
import * as SecureStore from 'expo-secure-store';
import { AppState } from 'react-native';
import { migrations } from '@finanzas/core/db/migrations.gen';
import { syncWanted, syncWithPeer, type Send, type Summary } from '@finanzas/core/sync/client';
import type { PhoneInfo } from '@finanzas/core/sync/protocol';
import { getSyncDb } from './db';
import { changed } from './ledger-events';

const post = (timeout: number): Send => async (url, body) => {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeout);
  try {
    const response = await fetch(url, { method: 'POST', body: body as unknown as BodyInit, signal: abort.signal });
    if (response.status === 403) throw new Error('O computador recusou o código. Pareie de novo');
    if (!response.ok) throw new Error(`O computador respondeu ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
  } catch (error) {
    if ((error as Error).name === 'AbortError' || /network|fetch failed/i.test((error as Error).message)) {
      throw new Error('Não encontrei o computador. Ele está ligado, com o finanzas aberto e na mesma rede Wi-Fi?');
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
};

async function info(): Promise<PhoneInfo> {
  let id = await SecureStore.getItemAsync('install');
  if (!id) await SecureStore.setItemAsync('install', (id = crypto.randomUUID()));
  const kind = Device.deviceType === Device.DeviceType.TABLET ? 'tablet' : Device.deviceType === Device.DeviceType.DESKTOP ? 'desktop' : 'phone';
  const ip = await Network.getIpAddressAsync().catch(() => '');
  return { id, kind, model: Device.modelName ?? '', ip: ip === '0.0.0.0' ? '' : ip };
}

let running: Promise<Summary> | undefined;

/** Uma de cada vez: quem pede durante a viagem recebe o resultado dela. */
export const syncNow = () =>
  (running ??= (async () => syncWithPeer(await getSyncDb(), post(60_000), migrations.length, await info()))().finally(() => {
    running = undefined;
    changed();
  }));

/** Com o app aberto, pergunta de tempos em tempos se o computador pediu para sincronizar. */
export function watchRequests() {
  let asking = false;
  const timer = setInterval(() => {
    if (asking || running || AppState.currentState !== 'active') return;
    asking = true;
    void (async () => {
      if (await syncWanted(await getSyncDb(), post(4000))) await syncNow();
    })()
      // computador desligado ou fora da rede: tenta de novo depois
      .catch(() => {})
      .finally(() => (asking = false));
  }, 5000);
  return () => clearInterval(timer);
}
