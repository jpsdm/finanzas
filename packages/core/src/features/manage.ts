/** Cadastros e ações que a web e o celular fazem do mesmo jeito. */
import { eq, inArray } from 'drizzle-orm';
import { idFor } from '../db/ids';
import * as s from '../db/schema';
import type { Database, Db } from '../db/types';
import { today } from '../domain/dates';
import { planSplit } from '../domain/rules';
import { listShares, settle } from './sharing';
import { createEntry, removeOne, updateCardDays, updateEntry, changedFields, type EntryType, type Scope } from './entries';
import { setDestination } from './reconciliation';
import { suggestCategory } from './suggest';
import { aiSettings } from './settings';
import type { Classifier } from '../ai/client';

const required = (value: string, label: string) => {
  if (!value.trim()) throw new Error(`Informe ${label}`);
  return value.trim();
};

export async function createTag(db: Db, name: string): Promise<number> {
  const clean = required(name, 'o nome');
  const found = (await db.select().from(s.tags)).find((t) => t.name.toLocaleLowerCase('pt-BR') === clean.toLocaleLowerCase('pt-BR'));
  if (found) return found.id;
  const id = await idFor(db, s.tags, 'tag', clean.toLocaleLowerCase('pt-BR'));
  await db.insert(s.tags).values({ id, name: clean });
  return id;
}

export const removeTag = (db: Db, id: number) => db.delete(s.tags).where(eq(s.tags.id, id));

export async function findOrCreatePerson(db: Db, name: string): Promise<number> {
  const clean = required(name, 'o nome');
  const lower = clean.toLocaleLowerCase('pt-BR');
  const found = (await db.select().from(s.people)).find((p) => p.name.toLocaleLowerCase('pt-BR') === lower);
  if (found) {
    // digitar o nome de novo traz a pessoa de volta às sugestões
    await db.delete(s.settings).where(eq(s.settings.key, hiddenPerson(found.id)));
    return found.id;
  }
  const id = await idFor(db, s.people, 'person', lower);
  await db.insert(s.people).values({ id, name: clean });
  return id;
}

export const hiddenPerson = (id: number) => `person.hidden.${id}`;

/**
 * Tira um nome das sugestões. Quem já tem dívida registrada só fica escondido:
 * apagar levaria junto as dívidas e mudaria as suas despesas.
 */
export async function forgetPerson(db: Db, id: number) {
  const [owes] = await db.select({ id: s.shares.id }).from(s.shares).where(eq(s.shares.personId, id)).limit(1);
  if (!owes) return void (await db.delete(s.people).where(eq(s.people.id, id)));
  const row = { key: hiddenPerson(id), value: '1' };
  await db.insert(s.settings).values(row).onConflictDoUpdate({ target: s.settings.key, set: row });
}

export type SplitPerson = {
  personId?: number;
  name?: string;
  amountCents: number;
  /** dinheiro entregue; ausente em todos = não mexer no que está gravado */
  cashCents?: number;
  /** nome de quem esta pessoa inteirou com o que passou da parte dela */
  cover?: string;
};

/** Quem vai te reembolsar: valor zero = divisão igual entre você e as pessoas marcadas. */
export async function resolveShares(db: Db, people: SplitPerson[], totalCents: number, entryId?: number) {
  const known = await db.select().from(s.people);
  const lower = (v = '') => v.trim().toLocaleLowerCase('pt-BR');
  const nameOf = (p: SplitPerson) => lower(p.name || known.find((k) => k.id === p.personId)?.name);
  // o mesmo nome duas vezes é uma pessoa só
  const picked = [...new Map(people.map((p) => [nameOf(p) || `#${p.personId}`, p])).values()];
  const names = picked.map(nameOf);
  const paid = new Map<number, number>();
  if (entryId) {
    const rows = await db
      .select({ personId: s.shares.personId, cents: s.settlements.amountCents, incomeEntryId: s.settlements.incomeEntryId })
      .from(s.settlements)
      .innerJoin(s.shares, eq(s.settlements.shareId, s.shares.id))
      .where(eq(s.shares.entryId, entryId));
    for (const x of rows) if (x.incomeEntryId) paid.set(x.personId, (paid.get(x.personId) ?? 0) + x.cents);
  }
  const hasCash = picked.some((p) => p.cashCents !== undefined);
  const plan = planSplit(
    totalCents,
    picked.map((p) => {
      const cover = p.cover ? names.indexOf(lower(p.cover)) : -1;
      return { amountCents: p.amountCents, cashCents: p.cashCents, cover: cover < 0 ? undefined : cover, paidCents: paid.get(p.personId ?? 0) };
    }),
  );
  if (hasCash && plan.error) throw new Error(plan.error);
  const ids: number[] = [];
  for (const p of picked) ids.push(p.personId ?? (await findOrCreatePerson(db, p.name ?? '')));
  return {
    shares: ids.map((personId, i) => ({ personId, amountCents: plan.amounts[i]! })),
    cash: hasCash ? plan.cash.map((c) => ({ personId: ids[c.on]!, payerId: ids[c.by]!, cents: c.cents })) : undefined,
  };
}

export type EntryValues = {
  id?: number;
  type: EntryType;
  description: string;
  amountCents: number;
  date: string;
  accountId: number;
  toAccountId?: number | null;
  categoryId?: number | null;
  paid: boolean;
  notes?: string | null;
  invoiceMonth?: string | null;
  tagIds?: number[];
  people?: SplitPerson[];
  scope?: Scope;
  mode?: 'once' | 'installments' | 'repeat';
  installments?: number;
  frequency?: 'weekly' | 'monthly' | 'yearly';
  repeatUntil?: string | null;
  /** você escolheu a categoria (ou tirou): não sugerir por cima */
  categoryTouched?: boolean;
  categoryHint?: 'history' | 'ai';
};

/** Salvar o formulário de lançamento, novo ou existente. Devolve os ids salvos. */
export async function saveEntry(db: Database, input: EntryValues, classify: Classifier | null = null) {
  const { type } = input;
  const amountCents = input.amountCents;
  const common = {
    description: input.description.trim(),
    amountCents,
    date: input.date,
    accountId: input.accountId,
    categoryId: type === 'transfer' ? null : input.categoryId || null,
    paid: input.paid,
    notes: input.notes?.trim() || null,
    invoiceMonth: input.invoiceMonth || null,
    tagIds: input.tagIds ?? [],
    ...(type === 'expense' ? await resolveShares(db, input.people ?? [], amountCents, input.id) : { shares: [] }),
  };
  const toAccountId = type === 'transfer' ? input.toAccountId || 0 : 0;
  if (toAccountId && toAccountId === common.accountId) throw new Error('Origem e destino precisam ser diferentes');
  if (input.id) {
    required(common.description, 'a descrição');
    const scope = input.scope ?? 'one';
    const patch = await changedFields(db, input.id, common, scope);
    const [before] = await db.select().from(s.entries).where(eq(s.entries.id, input.id));
    await updateEntry(db, input.id, patch, scope);
    // só quando você trocou o destino: "Todas" não pode sobrescrever meses alterados um a um
    if (toAccountId && toAccountId !== before?.toAccountId) await setDestination(db, input.id, toAccountId, scope, patch.invoiceMonth);
    return [input.id];
  }
  const mode = input.mode ?? 'once';
  const installments = mode === 'installments' ? (input.installments ?? 0) : 1;
  if (mode === 'installments' && !(Number.isInteger(installments) && installments >= 2 && installments <= 120)) {
    throw new Error('Informe em quantas parcelas, de 2 a 120');
  }
  // sugestão que você não mexeu; se salvou antes de ela chegar, vale o histórico
  let categorySource = input.categoryHint;
  if (!common.categoryId && type !== 'transfer' && !input.categoryTouched) {
    const { suggest } = await aiSettings(db);
    const found = await suggestCategory(db, common.description, type, classify, suggest);
    if (found) {
      common.categoryId = found.categoryId;
      categorySource = found.source;
    }
  }
  return createEntry(db, {
    ...common,
    categorySource,
    type,
    toAccountId: toAccountId || null,
    installments,
    repeat: mode === 'repeat' ? (input.frequency ?? 'monthly') : null,
    repeatUntil: input.repeatUntil || null,
  });
}

export async function payInvoice(db: Database, input: { cardId: number; accountId: number; amountCents: number; date: string; month: string }) {
  const [id] = await createEntry(db, {
    type: 'transfer',
    description: 'Pagamento de fatura',
    amountCents: input.amountCents,
    date: input.date,
    accountId: input.accountId,
    toAccountId: input.cardId,
    paid: true,
  });
  await db.update(s.entries).set({ invoiceMonth: input.month }).where(eq(s.entries.id, id!));
}

export type AccountValues = {
  id?: number;
  kind: 'account' | 'card';
  name: string;
  color?: string;
  openingBalanceCents: number;
  closingDay?: number;
  dueDay?: number;
  limitCents?: number;
};

export async function saveAccount(db: Database, input: AccountValues) {
  const { kind, closingDay = 0, dueDay = 0 } = input;
  if (kind === 'card' && !(closingDay >= 1 && closingDay <= 31 && dueDay >= 1 && dueDay <= 31)) {
    throw new Error('Informe os dias de fechamento e vencimento (1 a 31)');
  }
  const values = {
    name: required(input.name, 'o nome'),
    kind,
    color: input.color || '#8b7cf6',
    openingBalanceCents: input.openingBalanceCents,
    closingDay: kind === 'card' ? closingDay : null,
    dueDay: kind === 'card' ? dueDay : null,
    limitCents: input.limitCents || null,
  };
  if (!input.id) return void (await db.insert(s.accounts).values(values));
  if (kind === 'card') await updateCardDays(db, input.id, closingDay, dueDay);
  await db.update(s.accounts).set(values).where(eq(s.accounts.id, input.id));
}

export const archiveAccount = (db: Db, id: number, archived: boolean) => db.update(s.accounts).set({ archived }).where(eq(s.accounts.id, id));

export async function saveCategory(
  db: Db,
  input: { id?: number; name: string; type: 'expense' | 'income'; color?: string; parentId?: number | null; icon?: string | null },
) {
  const values = {
    name: required(input.name, 'o nome'),
    type: input.type,
    color: input.color || '#8b7cf6',
    parentId: input.parentId || null,
    icon: input.icon || null,
  };
  if (input.id) return void (await db.update(s.categories).set(values).where(eq(s.categories.id, input.id)));
  const id = await idFor(db, s.categories, 'category', values.type, values.name.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase());
  await db.insert(s.categories).values({ id, ...values });
}

export const archiveCategory = (db: Db, id: number, archived: boolean) => db.update(s.categories).set({ archived }).where(eq(s.categories.id, id));

/** A categoria e as subcategorias dela. */
async function family(db: Db, id: number) {
  const all = await db.select().from(s.categories);
  const root = all.find((c) => c.id === id);
  if (!root) throw new Error('Categoria não encontrada');
  if (root.system) throw new Error('Essa categoria é usada pelo app nos reembolsos e não pode ser excluída');
  return [root.id, ...all.filter((c) => c.parentId === root.id && !c.system).map((c) => c.id)];
}

/** O que a exclusão alcança, para avisar antes. */
export async function categoryUsage(db: Db, id: number) {
  const ids = await family(db, id);
  const entries = await db.select({ id: s.entries.id }).from(s.entries).where(inArray(s.entries.categoryId, ids));
  const recurrences = await db.select({ id: s.recurrences.id }).from(s.recurrences).where(inArray(s.recurrences.categoryId, ids));
  return { entries: entries.length, recurrences: recurrences.length, subcategories: ids.length - 1 };
}

/**
 * `keep`: os lançamentos ficam, sem categoria. `delete`: lançamentos e contas fixas vão junto.
 * As subcategorias acompanham, e os limites da categoria somem nos dois casos.
 */
export async function deleteCategory(db: Database, id: number, mode: 'keep' | 'delete') {
  await db.transaction(async (tx) => {
    const ids = await family(tx, id);
    if (mode === 'delete') {
      const rows = await tx.select({ id: s.entries.id }).from(s.entries).where(inArray(s.entries.categoryId, ids));
      for (const row of rows) await removeOne(tx, row.id, 'one');
      await tx.delete(s.recurrences).where(inArray(s.recurrences.categoryId, ids));
    } else {
      // foi uma decisão sua: a categorização automática não preenche de novo
      await tx
        .update(s.entries)
        .set({ categoryId: null, categorySource: 'user', categorySetAt: new Date().toISOString() })
        .where(inArray(s.entries.categoryId, ids));
      await tx.update(s.recurrences).set({ categoryId: null }).where(inArray(s.recurrences.categoryId, ids));
    }
    await tx.delete(s.budgets).where(inArray(s.budgets.categoryId, ids));
    await tx.delete(s.categories).where(inArray(s.categories.id, ids));
  });
}

export async function connectionFor(db: Db, itemId: string) {
  const clean = required(itemId, 'o itemId');
  const load = async () => (await db.select().from(s.connections).where(eq(s.connections.itemId, clean)))[0];
  const found = await load();
  if (found) return found;
  await db.insert(s.connections).values({ id: await idFor(db, s.connections, 'connection', clean), itemId: clean, name: 'Banco' });
  return (await load())!;
}

/** contas e lançamentos importados continuam no app */
export const removeConnection = (db: Db, id: number) => db.delete(s.connections).where(eq(s.connections.id, id));

/** Liga um recebimento (PIX) à dívida de alguém. */
export async function receiveShare(
  db: Database,
  shareId: number,
  incomeEntryId: number,
  opts: { amountCents?: number; forgiveRest?: boolean; coverPersonId?: number } = {},
) {
  if (!incomeEntryId) throw new Error('Escolha o recebimento');
  const share = (await listShares(db)).find((x) => x.id === shareId);
  const [income] = await db.select().from(s.entries).where(eq(s.entries.id, incomeEntryId));
  if (!share || !income) throw new Error('Não encontrado');
  await settle(db, { ...opts, shareIds: [shareId], incomeEntryId, date: income.date });
}

export async function saveEvent(db: Db, title: string, date: string) {
  await db.insert(s.agendaEvents).values({ title: required(title, 'o título'), date: date || today() });
}
export const setEventDone = (db: Db, id: number, done: boolean) => db.update(s.agendaEvents).set({ done }).where(eq(s.agendaEvents.id, id));
export const removeEvent = (db: Db, id: number) => db.delete(s.agendaEvents).where(eq(s.agendaEvents.id, id));
