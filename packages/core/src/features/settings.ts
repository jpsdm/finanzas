import type { Database } from '@finanzas/core/db/types';
import * as s from '@finanzas/core/db/schema';

/** Funções que mandam dados para a IA. Desligada, a função segue só com o seu histórico. */
export const AI_FEATURES = ['categorize', 'suggest', 'budget', 'health'] as const;
export type AiFeature = (typeof AI_FEATURES)[number];

export async function aiSettings(db: Database): Promise<Record<AiFeature, boolean>> {
  const stored = new Map((await db.select().from(s.settings)).map((x) => [x.key, x.value]));
  const on = (feature: AiFeature) => stored.get(`ai.${feature}`) !== '0';
  return { categorize: on('categorize'), suggest: on('suggest'), budget: on('budget'), health: on('health') };
}

export async function setAiSetting(db: Database, feature: AiFeature, on: boolean) {
  if (!AI_FEATURES.includes(feature)) throw new Error('Opção desconhecida');
  const row = { key: `ai.${feature}`, value: on ? '1' : '0' };
  await db.insert(s.settings).values(row).onConflictDoUpdate({ target: s.settings.key, set: row });
}
