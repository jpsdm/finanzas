import { idFor } from '../db/ids';
import { sha1 } from '@finanzas/core/domain/sha1';
import type { Database } from '@finanzas/core/db/types';
import * as s from '@finanzas/core/db/schema';
import { eq } from 'drizzle-orm';

type Category = typeof s.categories.$inferSelect;

/** As que o histórico e a IA podem escolher: ativas e sem as de reembolso. */
export const usableCategories = (all: Category[]) => all.filter((c) => !c.archived && !c.system);

export const categoryNamer = (categories: Category[]) => (c: Category) => {
  const parent = categories.find((p) => p.id === c.parentId);
  return parent ? `${parent.name} > ${c.name}` : c.name;
};

/** Muda quando a lista muda; só então a IA é consultada de novo sobre o que não soube. */
export function categorySignatures(categories: Category[]) {
  const nameOf = categoryNamer(categories);
  const of = (type: Category['type']) =>
    sha1(categories.filter((c) => c.type === type).map((c) => `${c.id}:${nameOf(c)}`).sort().join('|'));
  return { expense: of('expense'), income: of('income') };
}

const COLORS = ['#4f9cf9', '#7c5cd6', '#d6336c', '#f97d5b', '#eab308', '#43b466', '#22c3a6', '#38bdf8', '#3b5bdb', '#e03131'];
const plainName = (name: string) => name.normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toLowerCase();

/** Criação rápida, só pelo nome: se já existe (mesmo arquivada), usa a que existe. O ícone vem do nome. */
export async function findOrCreateCategory(db: Database, name: string, type: Category['type']): Promise<number> {
  if (!name.trim()) throw new Error('Informe o nome');
  const all = await db.select().from(s.categories);
  const found = all.find((c) => c.type === type && c.system !== 'reimbursable' && plainName(c.name) === plainName(name));
  if (found) {
    if (found.archived) await db.update(s.categories).set({ archived: false }).where(eq(s.categories.id, found.id));
    return found.id;
  }
  const [created] = await db
    .insert(s.categories)
    .values({ id: await idFor(db, s.categories, 'category', type, plainName(name)), name: name.trim(), type, color: COLORS[all.length % COLORS.length]! })
    .returning({ id: s.categories.id });
  return created!.id;
}
