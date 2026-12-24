/** O que um assistente (MCP, Siri) pode fazer, falando nomes em vez de ids e reais em vez de centavos. */
import * as s from '../db/schema';
import type { Database, Db } from '../db/types';
import type { Classifier } from '../ai/client';
import { dateInMonth, monthOf, today, toSaoPauloDate } from '../domain/dates';
import { categoryNamer, usableCategories } from './categories';
import { changedFields, materializeRecurrences, updateEntry, type Scope } from './entries';
import { createTag, findOrCreatePerson, saveEntry } from './manage';
import { accountBalance, breakdown, budgetStatus, cardAvailable, invoice, loadAll, monthTotals, type Ledger } from './reports';
import { listShares } from './sharing';

const plain = (v: string) => v.normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toLowerCase();
export const reais = (cents: number) => Math.round(cents) / 100;
export const centsOf = (value: number) => {
  const cents = Math.round(value * 100);
  if (!Number.isSafeInteger(cents) || cents <= 0) throw new Error('Informe um valor maior que zero');
  return cents;
};

/** Pelo nome: exato, senão o único que contém. Na dúvida é erro, nunca palpite. */
export function pickByName<T>(items: T[], nameOf: (item: T) => string, wanted: string, label: string): T {
  const q = plain(wanted);
  const exact = items.filter((i) => plain(nameOf(i)) === q);
  const found = exact.length ? exact : q ? items.filter((i) => plain(nameOf(i)).includes(q)) : [];
  if (found.length === 1) return found[0]!;
  const names = (found.length ? found : items).map(nameOf).join(', ');
  throw new Error(found.length ? `"${wanted}" serve para mais de um(a) ${label}: ${names}` : `Não achei ${label} "${wanted}". Existem: ${names || 'nenhum(a)'}`);
}

const activeAccounts = (ledger: Ledger) => ledger.accounts.filter((a) => !a.archived);

/** `guess`: sem ninguém para perguntar (ou nome não reconhecido), vale a do último lançamento seu. */
function accountFor(ledger: Ledger, name: string | undefined, guess: boolean) {
  const accounts = activeAccounts(ledger);
  if (name?.trim()) {
    try {
      return pickByName(accounts, (a) => a.name, name, 'conta');
    } catch (error) {
      if (!guess) throw error;
    }
  }
  const banks = accounts.filter((a) => a.kind === 'account');
  if (banks.length === 1) return banks[0]!;
  if (guess) {
    const last = ledger.entries
      .filter((e) => e.source === 'manual' && e.type !== 'transfer')
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((e) => accounts.find((a) => a.id === e.accountId))
      .find(Boolean);
    const fallback = last ?? banks[0] ?? accounts[0];
    if (fallback) return fallback;
  }
  throw new Error(`Diga a conta ou o cartão: ${accounts.map((a) => a.name).join(', ') || 'nenhum cadastrado'}`);
}

function categoryFor(ledger: Ledger, type: 'expense' | 'income', name: string) {
  const full = categoryNamer(ledger.categories);
  const options = usableCategories(ledger.categories).filter((c) => c.type === type);
  const direct = options.filter((c) => plain(c.name) === plain(name) || plain(full(c)) === plain(name));
  return direct.length === 1 ? direct[0]! : pickByName(options, full, name, 'categoria');
}

async function tagIds(db: Db, names: string[]) {
  const ids: number[] = [];
  for (const name of names) ids.push(await createTag(db, name));
  return [...new Set(ids)];
}

export type NewEntry = {
  type: 'expense' | 'income' | 'transfer';
  description: string;
  amount: number;
  date?: string;
  account?: string;
  /** destino de uma transferência */
  to?: string;
  category?: string;
  paid?: boolean;
  tags?: string[];
  splitWith?: { name: string; amount?: number }[];
  installments?: number;
  repeat?: 'weekly' | 'monthly' | 'yearly';
  notes?: string;
};

export async function addEntry(db: Database, input: NewEntry, { classify = null as Classifier | null, guess = false } = {}) {
  const ledger = await loadAll(db);
  const account = accountFor(ledger, input.account, guess);
  const to = input.type === 'transfer' ? pickByName(activeAccounts(ledger), (a) => a.name, input.to ?? '', 'conta de destino') : null;
  // quem fala com um assistente e erra o nome da categoria não pode perder o lançamento
  let categoryId: number | null = null;
  if (input.category?.trim() && input.type !== 'transfer') {
    try {
      categoryId = categoryFor(ledger, input.type, input.category).id;
    } catch (error) {
      if (!guess) throw error;
    }
  }
  const ids = await saveEntry(
    db,
    {
      type: input.type,
      description: input.description,
      amountCents: centsOf(input.amount),
      date: input.date || today(),
      accountId: account.id,
      toAccountId: to?.id,
      categoryId,
      // como no app: despesa nasce em aberto
      paid: input.paid ?? input.type !== 'expense',
      notes: input.notes,
      tagIds: await tagIds(db, input.tags ?? []),
      people: (input.splitWith ?? []).map((p) => ({ name: p.name, amountCents: p.amount ? centsOf(p.amount) : 0 })),
      mode: input.repeat ? 'repeat' : (input.installments ?? 1) > 1 ? 'installments' : 'once',
      installments: input.installments,
      frequency: input.repeat,
    },
    classify,
  );
  return { ids, account: account.name };
}

export type EntryChanges = {
  description?: string;
  amount?: number;
  date?: string;
  account?: string;
  category?: string;
  paid?: boolean;
  tags?: string[];
  splitWith?: { name: string; amount?: number }[];
  notes?: string;
  scope?: Scope;
};

export async function editEntry(db: Database, id: number, changes: EntryChanges) {
  const ledger = await loadAll(db);
  const entry = ledger.entries.find((e) => e.id === id);
  if (!entry) throw new Error('Lançamento não encontrado');
  if (changes.splitWith && entry.type !== 'expense') throw new Error('Só despesas podem ser divididas');
  const amountCents = changes.amount === undefined ? entry.amountCents : centsOf(changes.amount);
  let categoryId = entry.categoryId;
  if (changes.category !== undefined && entry.type !== 'transfer') {
    categoryId = changes.category.trim() ? categoryFor(ledger, entry.type, changes.category).id : null;
  }
  let shares = ledger.shares.filter((x) => x.entryId === id).map((x) => ({ personId: x.personId, amountCents: x.amountCents }));
  if (changes.splitWith) {
    const people: { personId: number; amountCents: number }[] = [];
    const equal = Math.floor(amountCents / (changes.splitWith.length + 1));
    for (const p of changes.splitWith) {
      people.push({ personId: await findOrCreatePerson(db, p.name), amountCents: p.amount ? centsOf(p.amount) : equal });
    }
    shares = people;
  }
  const scope = changes.scope ?? 'one';
  const patch = await changedFields(
    db,
    id,
    {
      description: changes.description?.trim() || entry.description,
      amountCents,
      date: changes.date || entry.date,
      accountId: changes.account ? accountFor(ledger, changes.account, false).id : entry.accountId,
      categoryId,
      paid: changes.paid ?? entry.paid,
      notes: changes.notes === undefined ? entry.notes : changes.notes.trim() || null,
      invoiceMonth: null,
      tagIds: changes.tags ? await tagIds(db, changes.tags) : ledger.entryTags.filter((t) => t.entryId === id).map((t) => t.tagId),
      shares,
    },
    scope,
  );
  await updateEntry(db, id, patch, scope);
}

/** Os dados com as contas fixas em dia. */
async function current(db: Database) {
  await materializeRecurrences(db);
  return loadAll(db);
}

export type EntryQuery = {
  from?: string;
  to?: string;
  type?: 'expense' | 'income' | 'transfer';
  account?: string;
  category?: string;
  tag?: string;
  search?: string;
  unpaid?: boolean;
  limit?: number;
};

export async function listEntries(db: Database, query: EntryQuery = {}) {
  const ledger = await current(db);
  const people = new Map((await db.select().from(s.people)).map((p) => [p.id, p.name]));
  const month = monthOf(today());
  const from = query.from ?? `${month}-01`;
  const to = query.to ?? dateInMonth(month, 31);
  const account = query.account ? pickByName(ledger.accounts, (a) => a.name, query.account, 'conta') : null;
  const tag = query.tag ? pickByName(ledger.tags, (t) => t.name, query.tag, 'tag') : null;
  const full = categoryNamer(ledger.categories);
  const wanted = query.category ? plain(query.category) : '';
  const found = ledger.entries
    .filter((e) => e.date >= from && e.date <= to && !e.pixEntryId)
    .filter((e) => !query.type || e.type === query.type)
    .filter((e) => !account || e.accountId === account.id || e.toAccountId === account.id)
    .filter((e) => !tag || ledger.entryTags.some((t) => t.entryId === e.id && t.tagId === tag.id))
    .filter((e) => !wanted || (e.categoryId !== null && plain(full(ledger.categoryById.get(e.categoryId)!)).includes(wanted)))
    .filter((e) => !query.search || plain(e.description).includes(plain(query.search)))
    .filter((e) => !query.unpaid || !e.paid)
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  const limit = Math.min(query.limit ?? 50, 200);
  return {
    from,
    to,
    total: found.length,
    entries: found.slice(0, limit).map((e) => ({
      id: e.id,
      type: e.type,
      description: e.description,
      amount: reais(e.amountCents),
      date: e.date,
      paid: e.paid,
      account: ledger.accountById.get(e.accountId)?.name,
      to: e.toAccountId ? ledger.accountById.get(e.toAccountId)?.name : undefined,
      category: e.categoryId ? full(ledger.categoryById.get(e.categoryId)!) : undefined,
      tags: ledger.entryTags.filter((t) => t.entryId === e.id).map((t) => ledger.tagById.get(t.tagId)!.name),
      splitWith: ledger.shares.filter((x) => x.entryId === e.id).map((x) => ({ name: people.get(x.personId), amount: reais(x.amountCents) })),
      installment: e.installmentTotal ? `${e.installmentNumber}/${e.installmentTotal}` : undefined,
    })),
  };
}

export async function accounts(db: Database) {
  const ledger = await current(db);
  return activeAccounts(ledger).map((a) => {
    const value = a.kind === 'account' ? accountBalance(ledger, a.id) : cardAvailable(ledger, a.id);
    return {
      name: a.name,
      kind: a.kind,
      ...(a.kind === 'account' ? { balance: reais(value!) } : { available: value === null ? null : reais(value) }),
    };
  });
}

/** Saldo somado das contas (cartões ficam de fora). */
export async function totalBalance(db: Database) {
  const ledger = await current(db);
  return reais(activeAccounts(ledger).filter((a) => a.kind === 'account').reduce((sum, a) => sum + accountBalance(ledger, a.id), 0));
}

export async function categories(db: Db) {
  const all = await db.select().from(s.categories);
  const full = categoryNamer(all);
  return usableCategories(all).map((c) => ({ name: full(c), type: c.type })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

export async function overview(db: Database, month = monthOf(today())) {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error('Mês no formato AAAA-MM');
  const ledger = await current(db);
  const totals = monthTotals(ledger, month);
  const owed = (await listShares(db)).filter((x) => x.openCents > 0);
  const cards = activeAccounts(ledger).filter((a) => a.kind === 'card');
  return {
    month,
    income: reais(totals.income),
    expense: reais(totals.expense),
    result: reais(totals.income - totals.expense),
    balance: await totalBalance(db),
    accounts: await accounts(db),
    byCategory: breakdown(ledger, month, 'category').map((x) => ({ category: x.name, amount: reais(x.cents) })),
    budgets: (await budgetStatus(db, ledger, month))
      .filter((b) => b.limitCents > 0)
      .map((b) => ({ category: b.category.name, limit: reais(b.limitCents), spent: reais(b.spentCents), left: reais(b.limitCents - b.spentCents) })),
    invoices: cards.map((card) => {
      const bill = invoice(ledger, card.id, month);
      return { card: card.name, total: reais(bill.total), open: reais(bill.open), due: bill.dueDate };
    }),
    toPay: ledger.entries
      .filter((e) => e.type === 'expense' && !e.paid && monthOf(e.date) === month && ledger.accountById.get(e.accountId)?.kind === 'account')
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((e) => ({ id: e.id, description: e.description, amount: reais(e.amountCents), date: e.date })),
    owedToYou: owed.map((x) => ({ person: x.person.name, description: x.entry.description, amount: reais(x.openCents) })),
  };
}

export const tagNames = async (db: Db) => (await db.select().from(s.tags).orderBy(s.tags.name)).map((t) => t.name);

/** O que a Siri anotou. `null`: pedido sem sentido, para descartar. */
export function fromVoice(name: string, params: Record<string, unknown>, createdAt: number): NewEntry | null {
  const { description, amount, account, category } = params;
  if (name !== 'expense' && name !== 'income') return null;
  if (typeof description !== 'string' || !description.trim() || typeof amount !== 'number' || !(amount >= 0.01)) return null;
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v : undefined);
  // a data é a do pedido, não a de quando o app abriu
  return { type: name, description, amount, account: text(account), category: text(category), date: toSaoPauloDate(new Date(createdAt).toISOString()) };
}
