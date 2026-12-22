import { and, eq, inArray, isNull } from 'drizzle-orm';
import * as schema from './schema';
import type { Database } from './client';

const EXPENSE = [
  ['Casa', '#4f9cf9'],
  ['Mercado', '#f97d5b'],
  ['Alimentação', '#f5a524'],
  ['Transporte', '#38bdf8'],
  ['Carro', '#ef4444'],
  ['Saúde', '#22c3a6'],
  ['Lazer', '#a78bfa'],
  ['Assinaturas', '#7c6cf0'],
  ['Pets', '#eab308'],
  ['Viagem', '#fb923c'],
  ['Dívidas e empréstimos', '#f472b6'],
  ['Outros', '#9ca3af'],
] as const;

const INCOME = [
  ['Salário', '#22c55e'],
  ['Rendimentos', '#14b8a6'],
  ['Outras receitas', '#84cc16'],
] as const;

export async function seedCategories(db: Database) {
  const existing = await db.select({ id: schema.categories.id }).from(schema.categories).limit(1);
  if (existing.length) return;
  await db.insert(schema.categories).values([
    ...EXPENSE.map(([name, color]) => ({ name, color, type: 'expense' as const })),
    ...INCOME.map(([name, color]) => ({ name, color, type: 'income' as const })),
  ]);
}

/** "Reembolsável" (a receber) e "Reembolso" (recebido). Adota uma categoria sua com o mesmo nome. */
export async function ensureSystemCategories(db: Database) {
  const wanted = [
    ['reimbursable', 'Reembolsável', '#f59337'],
    ['reimbursement', 'Reembolso', '#22c3a6'],
  ] as const;
  for (const [system, name, color] of wanted) {
    const all = await db.select().from(schema.categories);
    if (all.some((c) => c.system === system)) continue;
    const same = all.find((c) => c.type === 'income' && c.name.toLowerCase() === name.toLowerCase());
    if (same) await db.update(schema.categories).set({ system, archived: false }).where(eq(schema.categories.id, same.id));
    else await db.insert(schema.categories).values({ name, type: 'income', color, icon: 'refund', system });
  }
  // recebimentos já vinculados antes desta versão
  const [reimbursement] = (await db.select().from(schema.categories)).filter((c) => c.system === 'reimbursement');
  const linked = (await db.select().from(schema.settlements)).flatMap((x) => (x.incomeEntryId ? [x.incomeEntryId] : []));
  if (!reimbursement || !linked.length) return;
  await db
    .update(schema.entries)
    .set({ categoryId: reimbursement.id, categorySource: 'system' })
    .where(and(inArray(schema.entries.id, linked), isNull(schema.entries.categoryId), isNull(schema.entries.categorySource)));
}
