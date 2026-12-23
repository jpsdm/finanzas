import * as SecureStore from 'expo-secure-store';
import { mockClient } from '@finanzas/core/pluggy/mock';
import { httpClient } from '@finanzas/core/pluggy/client';
import { openAiChat, openAiClassifier } from '@finanzas/core/ai/client';

/**
 * Chaves do banco e da IA: ficam no Keychain (iPhone) ou cifradas pelo Keystore (Android).
 * Nunca no banco de dados, que é sincronizado e exportado.
 */
export type Secrets = { pluggyId?: string; pluggySecret?: string; aiKey?: string; aiModel?: string; aiUrl?: string };

const KEY = 'finanzas.secrets';

export async function readSecrets(): Promise<Secrets> {
  try {
    return JSON.parse((await SecureStore.getItemAsync(KEY)) ?? '{}') as Secrets;
  } catch {
    // simulador sem assinatura não tem Keychain: o app segue sem chaves
    return {};
  }
}

export async function writeSecrets(secrets: Secrets) {
  const filled = Object.fromEntries(Object.entries(secrets).filter(([, v]) => v?.trim()).map(([k, v]) => [k, v!.trim()]));
  if (!Object.keys(filled).length) return SecureStore.deleteItemAsync(KEY);
  await SecureStore.setItemAsync(KEY, JSON.stringify(filled), { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
}

export function pluggyFrom({ pluggyId, pluggySecret }: Secrets) {
  // "mock" nos dois campos usa o banco fictício, o mesmo do computador
  if (pluggyId === 'mock' && pluggySecret === 'mock') return mockClient();
  return pluggyId && pluggySecret ? httpClient(pluggyId, pluggySecret) : null;
}

const aiConfig = ({ aiKey, aiModel, aiUrl }: Secrets) =>
  aiModel && (aiKey || aiUrl) ? { baseUrl: aiUrl || 'https://api.openai.com/v1', apiKey: aiKey, model: aiModel } : null;

export async function classifier() {
  const config = aiConfig(await readSecrets());
  return config ? openAiClassifier(config) : null;
}

export async function chat() {
  const config = aiConfig(await readSecrets());
  return config ? openAiChat({ ...config, timeout: 90_000 }) : null;
}
