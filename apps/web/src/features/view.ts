import { connection } from 'next/server';
import { getDb } from '@/db/client';
import { monthOf, today } from '@finanzas/core/domain/dates';
import { materializeRecurrences } from '@finanzas/core/features/entries';
import { logoFor } from './branding';
import { iconKey } from '@/ui/icons';
import * as s from '@finanzas/core/db/schema';
import { loadAll, peopleList } from '@finanzas/core/features/reports';

export type Search = Promise<Record<string, string | undefined>>;

/** Carrega tudo que uma tela precisa (app de uma pessoa: o volume é pequeno). */
export async function getView(search?: Search) {
  await connection();
  const db = await getDb();
  await materializeRecurrences(db);
  const params = (await search) ?? {};
  const month = /^\d{4}-\d{2}$/.test(params.mes ?? '') ? params.mes! : monthOf(today());
  const ledger = await loadAll(db);
  const people = await peopleList(db);
  const connections = await db.select().from(s.connections);
  const logos = new Map(ledger.accounts.map((a) => [a.id, logoFor(a, connections)]));
  return { db, ledger, people, connections, logos, params, month, today: today() };
}

export type FormOptions = ReturnType<typeof formOptions>;

export function formOptions({ ledger, people, logos, today }: Awaited<ReturnType<typeof getView>>) {
  return {
    accounts: ledger.accounts.filter((a) => !a.archived).map(({ id, name, kind }) => ({ id, name, kind, logo: logos.get(id)! })),
    categories: ledger.categories
      .filter((c) => !c.archived && c.system !== 'reimbursable')
      .map(({ id, name, type, parentId, icon, color }) => ({
        id,
        type,
        icon: iconKey(name, icon),
        color,
        name: parentId ? `${ledger.categoryById.get(parentId)?.name} › ${name}` : name,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    tags: ledger.tags,
    people,
    today,
  };
}
