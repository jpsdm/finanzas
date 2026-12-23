import { and, eq } from 'drizzle-orm';
import type { Classifier } from '@finanzas/core/ai/client';
import type { Database } from '@finanzas/core/db/types';
import * as s from '@finanzas/core/db/schema';
import { isPersonTransfer, meaningful, merchantKey, similarity } from '@finanzas/core/domain/merchant';
import { categoryNamer, categorySignatures, usableCategories } from './categories';
import { learn } from './categorize';
import { bankDescriptions } from './installments';

export type Suggestion = { categoryId: number; source: 'history' | 'ai' };

type Entry = typeof s.entries.$inferSelect;
const WEIGHT = { user: 3, history: 2, ai: 1, system: 1 };

/**
 * A categoria mais usada entre os registros parecidos. Primeiro palavras inteiras; se nada,
 * o começo delas ("ube" acha "uber"). O que você escolheu pesa mais; empate, vale o mais novo.
 */
function closestRecords(entries: Entry[], keys: ((e: Entry) => string)[], wanted: string): number | null {
  const typed = meaningful(wanted);
  if (!typed.length) return null;
  const known = entries.map((e) => ({ e, keys: keys.map((k) => k(e)).filter(Boolean) }));
  const whole = (other: string) => {
    const words = meaningful(other);
    return typed.every((t) => words.includes(t)) || similarity(other, wanted) >= 0.6;
  };
  const prefix = (other: string) => {
    const words = meaningful(other);
    return typed.every((t) => t.length >= 3 && words.some((w) => w.startsWith(t)));
  };
  for (const matches of [whole, prefix]) {
    const score = new Map<number, { total: number; newest: string }>();
    for (const { e, keys } of known) {
      if (!keys.some(matches)) continue;
      const current = score.get(e.categoryId!) ?? { total: 0, newest: '' };
      current.total += WEIGHT[e.categorySource ?? 'history'];
      if (e.date > current.newest) current.newest = e.date;
      score.set(e.categoryId!, current);
    }
    const [best] = [...score].sort((a, b) => b[1].total - a[1].total || b[1].newest.localeCompare(a[1].newest));
    if (best) return best[0];
  }
  return null;
}

/**
 * Categoria para um lançamento novo: suas decisões, depois o que já foi categorizado,
 * depois o que a IA já respondeu e só então uma pergunta nova (se `classify` vier).
 */
export async function suggestCategory(
  db: Database,
  description: string,
  type: 'expense' | 'income',
  classify: Classifier | null,
  useAi = true,
): Promise<Suggestion | null> {
  const wanted = merchantKey(description);
  if (wanted.length < 3) return null;
  const categories = usableCategories(await db.select().from(s.categories));
  const active = new Set(categories.filter((c) => c.type === type).map((c) => c.id));
  const descriptions = await bankDescriptions(db);
  const entries = await db.select().from(s.entries).where(eq(s.entries.type, type));
  const key = (e: (typeof entries)[number]) => merchantKey(descriptions.get(e.id) ?? e.description);

  const decided = learn(entries, key, active)(type, wanted);
  if (decided === null) return null;
  if (decided) return { categoryId: decided, source: 'history' };

  const fromRecords = closestRecords(
    entries.filter((e) => e.categoryId && active.has(e.categoryId)),
    [(e) => key(e), (e) => merchantKey(e.description)],
    wanted,
  );
  if (fromRecords) return { categoryId: fromRecords, source: 'history' };
  if (!useAi || isPersonTransfer(description)) return null;
  const signature = categorySignatures(categories)[type];
  const [cached] = await db
    .select()
    .from(s.aiCategories)
    .where(and(eq(s.aiCategories.key, wanted), eq(s.aiCategories.type, type)));
  if (cached?.categoryId && active.has(cached.categoryId)) return { categoryId: cached.categoryId, source: 'ai' };
  if (!classify || (cached && cached.categoryId === null && cached.signature === signature)) return null;

  const nameOf = categoryNamer(categories);
  const [categoryId = null] = await classify(
    [{ key: wanted, type }],
    categories.map((c) => ({ id: c.id, type: c.type, name: nameOf(c), examples: [] })),
  );
  const row = { key: wanted, type, categoryId, signature };
  await db.insert(s.aiCategories).values(row).onConflictDoUpdate({ target: [s.aiCategories.key, s.aiCategories.type], set: row });
  return categoryId ? { categoryId, source: 'ai' } : null;
}
