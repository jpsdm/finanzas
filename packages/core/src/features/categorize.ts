import { and, eq, isNull, notInArray, or } from 'drizzle-orm';
import type { AiCategory, AiItem, Classifier } from '@finanzas/core/ai/client';
import type { Database } from '@finanzas/core/db/types';
import * as s from '@finanzas/core/db/schema';
import { isPersonTransfer, merchantKey, similarity } from '@finanzas/core/domain/merchant';
import { bankDescriptions } from './installments';
import { categoryNamer, categorySignatures, usableCategories } from './categories';

type Entry = typeof s.entries.$inferSelect;
type Type = AiItem['type'];
export type CategorizeResult = { history: number; ai: number; pending: number; warning?: string };

const BATCH = 40;
/** `null` = você deixou sem categoria de propósito; `undefined` = o histórico não sabe */
type Decision = number | null | undefined;

export function learn(entries: Entry[], key: (e: Entry) => string, active: Set<number>) {
  const examples = new Map<string, { type: Type; key: string; list: Entry[] }>();
  for (const e of entries) {
    if (e.categorySource !== 'user' || e.type === 'transfer' || !key(e)) continue;
    if (e.categoryId === null && !e.categorySetAt) continue;
    if (e.categoryId !== null && !active.has(e.categoryId)) continue;
    const id = `${e.type}|${key(e)}`;
    const group = examples.get(id) ?? { type: e.type, key: key(e), list: [] };
    group.list.push(e);
    examples.set(id, group);
  }

  const agreed = (list: Entry[]): Decision => {
    const newest = list.filter((e) => e.categorySetAt).sort((a, b) => b.categorySetAt!.localeCompare(a.categorySetAt!))[0];
    // a sua decisão mais recente vale; sem data, só se todas concordarem
    if (newest) return newest.categoryId;
    return new Set(list.map((e) => e.categoryId)).size === 1 ? list[0]!.categoryId : undefined;
  };

  return (type: Type, wanted: string): Decision => {
    if (!wanted) return undefined;
    const exact = examples.get(`${type}|${wanted}`);
    if (exact) return agreed(exact.list);
    const close = [...examples.values()].filter((g) => g.type === type && similarity(g.key, wanted) >= 0.6);
    const found = new Set(close.map((g) => agreed(g.list)));
    return found.size === 1 ? ([...found][0] ?? undefined) : undefined;
  };
}

/**
 * Categoriza o que está sem categoria nas contas: primeiro pelo seu histórico, depois pela IA.
 * O que já tem categoria não é tocado, tenha sido escolhida por você ou não.
 */
export async function categorize(
  db: Database,
  accountIds: number[],
  classify: Classifier | null,
  /** IA desligada: nem as respostas que ela já deu são aplicadas */
  useAi = true,
  /** restringe a estes lançamentos */
  only?: Set<number>,
): Promise<CategorizeResult> {
  const result: CategorizeResult = { history: 0, ai: 0, pending: 0 };
  if (!accountIds.length) return result;
  const categories = usableCategories(await db.select().from(s.categories));
  const active = new Set(categories.map((c) => c.id));
  const descriptions = await bankDescriptions(db);
  const keys = new Map<number, string>();
  const key = (e: Entry) => {
    let value = keys.get(e.id);
    if (value === undefined) keys.set(e.id, (value = merchantKey(descriptions.get(e.id) ?? e.description)));
    return value;
  };
  const all = await db.select().from(s.entries);
  const fromHistory = learn(all, key, active);
  const candidates = all.filter(
    (e) => accountIds.includes(e.accountId) && (only?.has(e.id) ?? true) && e.categoryId === null && !e.pixEntryId && e.type !== 'transfer' && e.categorySource !== 'user' && e.categorySource !== 'system',
  );

  const set = async (e: Entry, categoryId: number, source: 'history' | 'ai') => {
    // você pode ter editado enquanto a IA respondia
    const rows = await db
      .update(s.entries)
      .set({ categoryId, categorySource: source })
      .where(
        and(
          eq(s.entries.id, e.id),
          isNull(s.entries.categoryId),
          or(isNull(s.entries.categorySource), notInArray(s.entries.categorySource, ['user', 'system'])),
        ),
      )
      .returning({ id: s.entries.id });
    result[source] += rows.length;
  };

  const unknown: Entry[] = [];
  for (const e of candidates) {
    const decision = fromHistory(e.type as Type, key(e));
    if (typeof decision === 'number') await set(e, decision, 'history');
    else if (decision === undefined) unknown.push(e);
    else result.pending++;
  }

  const nameOf = categoryNamer(categories);
  const signatures = categorySignatures(categories);
  const cache = new Map((await db.select().from(s.aiCategories)).map((c) => [`${c.type}|${c.key}`, c]));

  const waiting = new Map<string, Entry[]>();
  for (const e of unknown) {
    const type = e.type as Type;
    const cached = useAi ? cache.get(`${type}|${key(e)}`) : undefined;
    if (cached?.categoryId && active.has(cached.categoryId)) await set(e, cached.categoryId, 'ai');
    else if (!useAi || !classify || !key(e) || isPersonTransfer(descriptions.get(e.id) ?? e.description)) result.pending++;
    else if (cached && cached.categoryId === null && cached.signature === signatures[type]) result.pending++;
    else waiting.set(`${type}|${key(e)}`, [...(waiting.get(`${type}|${key(e)}`) ?? []), e]);
  }
  if (!waiting.size || !classify) return result;

  const list: AiCategory[] = categories.map((c) => ({
    id: c.id,
    type: c.type,
    name: nameOf(c),
    examples: [
      ...new Set(
        all
          .filter((e) => e.categoryId === c.id && e.categorySource === 'user' && key(e))
          .filter((e) => !isPersonTransfer(descriptions.get(e.id) ?? e.description))
          .map(key),
      ),
    ].slice(-3),
  }));

  const groups = [...waiting.values()];
  for (let start = 0; start < groups.length; start += BATCH) {
    const batch = groups.slice(start, start + BATCH);
    const items = batch.map((g) => ({ key: key(g[0]!), type: g[0]!.type as Type }));
    let answers: (number | null)[];
    try {
      answers = await classify(items, list);
    } catch (error) {
      result.warning = `IA indisponível (${(error as Error).message})`;
      result.pending += groups.slice(start).reduce((sum, g) => sum + g.length, 0);
      break;
    }
    for (const [i, item] of items.entries()) {
      const categoryId = answers[i] ?? null;
      const row = { ...item, categoryId, signature: signatures[item.type] };
      await db.insert(s.aiCategories).values(row).onConflictDoUpdate({ target: [s.aiCategories.key, s.aiCategories.type], set: row });
      for (const e of batch[i]!) {
        if (categoryId) await set(e, categoryId, 'ai');
        else result.pending++;
      }
    }
  }
  return result;
}
