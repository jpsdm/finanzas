'use server';

import { disablePairing, enablePairing } from '@/features/sync-server';
import { eq } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { getDb, type Database } from '@/db/client';
import * as s from '@finanzas/core/db/schema';
import { today } from '@finanzas/core/domain/dates';
import { parseBRL } from '@finanzas/core/domain/money';
import { findOrCreateCategory } from '@finanzas/core/features/categories';
import * as ledger from '@finanzas/core/features/entries';
import { joinPix, splitPix } from '@finanzas/core/features/pix';
import * as planning from '@finanzas/core/features/planning';
import { markAsTransfer, reconcile, undoReconciliation, setDestination, unmarkTransfer } from '@finanzas/core/features/reconciliation';
import { connectionByItem, copyBudgets, loadAll, setBudget } from '@finanzas/core/features/reports';
import { chatFromEnv } from '@finanzas/core/ai/client';
import { suggestPlan, type Plan } from '@finanzas/core/features/advisor';
import { forgive, listShares, settle, undoSettlements } from '@finanzas/core/features/sharing';
import { suggestCategory } from '@finanzas/core/features/suggest';
import { bankFields, clientFromEnv, syncConnection, syncMessage } from '@finanzas/core/features/sync';
import { restoreBackup } from '@/features/backup';
import { aiSettings, setAiSetting, type AiFeature } from '@finanzas/core/features/settings';
import type { State } from '@/ui/forms';

const text = (d: FormData, k: string) => String(d.get(k) ?? '').trim();
const num = (d: FormData, k: string) => Number(text(d, k)) || 0;
const money = (d: FormData, k: string) => (text(d, k) ? parseBRL(text(d, k)) : 0);
const required = (value: string, label: string) => {
  if (!value) throw new Error(`Informe ${label}`);
  return value;
};

async function act(fn: (db: Database) => Promise<string | void>): Promise<State> {
  try {
    const message = await fn(await getDb());
    revalidatePath('/', 'layout');
    return { ok: Date.now(), message: message || undefined };
  } catch (error) {
    const raw = (error as Error).message;
    const cause = String((error as { cause?: { message?: string } }).cause?.message ?? '');
    if (/UNIQUE/i.test(raw + cause)) return { error: 'Já existe um registro com esse nome' };
    return { error: raw };
  }
}

async function readShares(db: Database, data: FormData, totalCents: number) {
  // nomes em pílulas mais o que ficou digitado sem confirmar
  const fresh = [
    ...data.getAll('newPerson').map((name, i) => ({ name: String(name).trim(), cents: money(data, `share_new_${i}`) })),
    ...text(data, 'newPersonDraft')
      .split(/[,;\n]/)
      .map((name) => ({ name: name.trim(), cents: 0 })),
  ].filter((x) => x.name);
  const picked = new Map(data.getAll('person').map((id) => [Number(id), money(data, `share_${id}`)]));
  for (const { name, cents } of fresh) {
    const lower = name.toLocaleLowerCase('pt-BR');
    let person = (await db.select().from(s.people)).find((p) => p.name.toLocaleLowerCase('pt-BR') === lower);
    person ??= (await db.insert(s.people).values({ name }).returning())[0]!;
    if (!picked.has(person.id)) picked.set(person.id, cents);
  }
  // campo vazio = divisão igual entre você e as pessoas marcadas
  const equal = Math.floor(totalCents / (picked.size + 1));
  return [...picked].map(([personId, cents]) => ({ personId, amountCents: cents || equal }));
}
export async function saveEntry(_: State, data: FormData) {
  return act(async (db) => {
    const id = num(data, 'id');
    const type = text(data, 'type') as ledger.EntryType;
    const amountCents = money(data, 'amount');
    const shares = type === 'expense' ? await readShares(db, data, amountCents) : [];
    const common = {
      description: text(data, 'description'),
      amountCents,
      date: text(data, 'date'),
      accountId: num(data, 'accountId'),
      categoryId: num(data, 'categoryId') || null,
      paid: data.has('paid'),
      notes: text(data, 'notes') || null,
      invoiceMonth: text(data, 'invoiceMonth') || null,
      tagIds: data.getAll('tag').map(Number),
      shares,
    };
    if (id) {
      required(common.description, 'a descrição');
      const scope = (text(data, 'scope') || 'one') as ledger.Scope;
      const patch = await ledger.changedFields(db, id, common, scope);
      const toAccountId = type === 'transfer' ? num(data, 'toAccountId') : 0;
      if (toAccountId && toAccountId === common.accountId) throw new Error('Origem e destino precisam ser diferentes');
      const [before] = await db.select().from(s.entries).where(eq(s.entries.id, id));
      await ledger.updateEntry(db, id, patch, scope);
      // só quando você trocou o destino: "Todas" não pode sobrescrever meses alterados um a um
      if (toAccountId && toAccountId !== before?.toAccountId) await setDestination(db, id, toAccountId, scope, patch.invoiceMonth);
      return;
    }
    const mode = text(data, 'mode');
    const installments = mode === 'installments' ? num(data, 'installments') : 1;
    if (mode === 'installments' && !(Number.isInteger(installments) && installments >= 2 && installments <= 120)) {
      throw new Error('Informe em quantas parcelas, de 2 a 120');
    }
    // sugestão que você não mexeu; se salvou antes de ela chegar, vale o histórico
    let categorySource = (text(data, 'categoryHint') || undefined) as 'history' | 'ai' | undefined;
    if (!common.categoryId && type !== 'transfer' && !data.has('categoryTouched')) {
      const { suggest } = await aiSettings(db);
      const found = await suggestCategory(db, common.description, type as 'expense' | 'income', null, suggest);
      if (found) {
        common.categoryId = found.categoryId;
        categorySource = found.source;
      }
    }
    await ledger.createEntry(db, {
      ...common,
      categorySource,
      type,
      toAccountId: num(data, 'toAccountId') || null,
      installments,
      repeat: mode === 'repeat' ? (text(data, 'frequency') as 'monthly') : null,
      repeatUntil: text(data, 'repeatUntil') || null,
    });
  });
}

export async function doUnmarkTransfer(_: State, data: FormData) {
  return act((db) => unmarkTransfer(db, num(data, 'id')));
}

export async function removeEntry(_: State, data: FormData) {
  return act((db) => ledger.deleteEntry(db, num(data, 'id'), (text(data, 'scope') || 'one') as ledger.Scope));
}

export async function removeEntries(_: State, data: FormData) {
  return act((db) => ledger.deleteEntries(db, data.getAll('id').map(Number), (text(data, 'scope') || 'one') as ledger.Scope));
}

export async function togglePaid(_: State, data: FormData) {
  return act((db) => ledger.updateEntry(db, num(data, 'id'), { paid: text(data, 'paid') === '1' }));
}

export async function doSetCategory(_: State, data: FormData) {
  return act(async (db) => {
    const id = num(data, 'entryId');
    const name = text(data, 'newCategory');
    let categoryId: number | null = num(data, 'categoryId') || null;
    if (name) {
      const [entry] = await db.select().from(s.entries).where(eq(s.entries.id, id));
      if (!entry || entry.type === 'transfer') throw new Error('Lançamento não encontrado');
      categoryId = await findOrCreateCategory(db, name, entry.type);
    }
    await ledger.updateEntry(db, id, { categoryId }, (text(data, 'scope') || 'one') as ledger.Scope);
  });
}

/** Criar sem sair do formulário de lançamento. */
export async function doCreateCategory(name: string, type: 'expense' | 'income'): Promise<{ id?: number; error?: string }> {
  let id: number | undefined;
  const state = await act(async (db) => {
    id = await findOrCreateCategory(db, name, type);
  });
  return state.error ? { error: state.error } : { id };
}

export async function doReconcile(_: State, data: FormData) {
  return act(async (db) => {
    const tx = num(data, 'bankTransactionId');
    if (!tx) throw new Error('Escolha o lançamento do banco');
    await reconcile(db, tx, num(data, 'entryId'));
  });
}

/** Liga um recebimento (PIX) à dívida de alguém. */
export async function doReceive(_: State, data: FormData) {
  return act(async (db) => {
    const shareId = num(data, 'shareId');
    const incomeEntryId = num(data, 'incomeEntryId');
    if (!incomeEntryId) throw new Error('Escolha o recebimento');
    const share = (await listShares(db)).find((x) => x.id === shareId);
    const [income] = await db.select().from(s.entries).where(eq(s.entries.id, incomeEntryId));
    if (!share || !income) throw new Error('Não encontrado');
    await settle(db, { shareIds: [shareId], incomeEntryId, date: income.date });
  });
}

export async function doUndoReconcile(_: State, data: FormData) {
  return act((db) => undoReconciliation(db, num(data, 'entryId')));
}

export async function doJoinPix(_: State, data: FormData) {
  return act((db) => joinPix(db, num(data, 'incomeId'), num(data, 'chargeId')));
}

export async function doSplitPix(_: State, data: FormData) {
  return act((db) => splitPix(db, num(data, 'chargeId')));
}

export async function doMarkTransfer(_: State, data: FormData) {
  return act((db) => markAsTransfer(db, num(data, 'entryId'), num(data, 'toAccountId')));
}

export async function payInvoice(_: State, data: FormData) {
  return act(async (db) => {
    const card = num(data, 'cardId');
    const [id] = await ledger.createEntry(db, {
      type: 'transfer',
      description: 'Pagamento de fatura',
      amountCents: money(data, 'amount'),
      date: text(data, 'date'),
      accountId: num(data, 'accountId'),
      toAccountId: card,
      paid: true,
    });
    await db.update(s.entries).set({ invoiceMonth: text(data, 'month') }).where(eq(s.entries.id, id!));
  });
}

export async function doSettle(_: State, data: FormData) {
  return act(async (db) => {
    const how = text(data, 'how'); // "entry:ID" | "account:ID" | "cash"
    if (!how) throw new Error('Diga como recebeu');
    const [kind, id] = how.split(':');
    await settle(db, {
      shareIds: data.getAll('share').map(Number),
      amountCents: money(data, 'amount') || undefined,
      incomeEntryId: kind === 'entry' ? Number(id) : null,
      accountId: kind === 'account' ? Number(id) : null,
      date: text(data, 'date') || today(),
    });
  });
}

export async function doForgive(_: State, data: FormData) {
  return act((db) => forgive(db, num(data, 'shareId')));
}

export async function doUndoSettle(_: State, data: FormData) {
  return act((db) => undoSettlements(db, num(data, 'shareId')));
}

export async function saveAccount(_: State, data: FormData) {
  return act(async (db) => {
    const kind = text(data, 'kind') as 'account' | 'card';
    const closingDay = num(data, 'closingDay');
    const dueDay = num(data, 'dueDay');
    if (kind === 'card' && !(closingDay >= 1 && closingDay <= 31 && dueDay >= 1 && dueDay <= 31)) {
      throw new Error('Informe os dias de fechamento e vencimento (1 a 31)');
    }
    const values = {
      name: required(text(data, 'name'), 'o nome'),
      kind,
      color: text(data, 'color') || '#8b7cf6',
      openingBalanceCents: money(data, 'opening'),
      closingDay: kind === 'card' ? closingDay : null,
      dueDay: kind === 'card' ? dueDay : null,
      limitCents: money(data, 'limit') || null,
    };
    const id = num(data, 'id');
    if (id) {
      if (kind === 'card') await ledger.updateCardDays(db, id, closingDay, dueDay);
      await db.update(s.accounts).set(values).where(eq(s.accounts.id, id));
    }
    else await db.insert(s.accounts).values(values);
  });
}

export async function archiveAccount(_: State, data: FormData) {
  return act(async (db) => {
    await db.update(s.accounts).set({ archived: text(data, 'archived') === '1' }).where(eq(s.accounts.id, num(data, 'id')));
  });
}

export async function saveCategory(_: State, data: FormData) {
  return act(async (db) => {
    const values = {
      name: required(text(data, 'name'), 'o nome'),
      type: text(data, 'type') as 'expense' | 'income',
      color: text(data, 'color') || '#8b7cf6',
      parentId: num(data, 'parentId') || null,
      icon: text(data, 'icon') || null,
    };
    const id = num(data, 'id');
    if (id) await db.update(s.categories).set(values).where(eq(s.categories.id, id));
    else await db.insert(s.categories).values(values);
  });
}

export async function archiveCategory(_: State, data: FormData) {
  return act(async (db) => {
    await db.update(s.categories).set({ archived: text(data, 'archived') === '1' }).where(eq(s.categories.id, num(data, 'id')));
  });
}

export async function saveTag(_: State, data: FormData) {
  return act(async (db) => {
    await db.insert(s.tags).values({ name: required(text(data, 'name'), 'o nome') });
  });
}

export async function removeTag(_: State, data: FormData) {
  return act(async (db) => {
    await db.delete(s.tags).where(eq(s.tags.id, num(data, 'id')));
  });
}

export async function saveBudget(_: State, data: FormData) {
  return act((db) => setBudget(db, num(data, 'categoryId'), text(data, 'month'), money(data, 'limit')));
}

export async function doCopyBudgets(_: State, data: FormData) {
  return act(async (db) => {
    const copied = await copyBudgets(db, text(data, 'month'));
    if (!copied) return 'Nada para copiar';
  });
}

/** Só calcula e devolve: nada é salvo antes de você aplicar. */
export async function suggestBudget(input: {
  month: string;
  basis: 'spending' | 'income';
  unit: 'value' | 'percent';
  amount: string;
  income: string;
  note: string;
}): Promise<{ plan?: Plan; error?: string }> {
  try {
    const chat = chatFromEnv(90_000);
    if (!chat) throw new Error('Configure AI_MODEL e AI_API_KEY no .env.local para usar a sugestão');
    const amount = input.unit === 'value' ? (input.amount ? parseBRL(input.amount) : 0) : Number(input.amount.replace(',', '.'));
    const db = await getDb();
    if (!(await aiSettings(db)).budget) throw new Error('A sugestão de limites está desligada em Configurações');
    const plan = await suggestPlan(
      db,
      await loadAll(db),
      {
        month: input.month,
        today: today(),
        goal: { basis: input.basis, unit: input.unit, amount },
        incomeCents: input.income ? parseBRL(input.income) : 0,
        note: input.note,
      },
      chat,
    );
    return { plan };
  } catch (error) {
    return { error: (error as Error).message };
  }
}

export async function applyBudgets(month: string, items: { categoryId: number; value: string }[]) {
  return act(async (db) => {
    if (!/^\d{4}-\d{2}$/.test(month)) throw new Error('Mês inválido');
    await db.transaction(async (tx) => {
      for (const item of items) await setBudget(tx, item.categoryId, month, item.value ? parseBRL(item.value) : 0);
    });
  });
}

export async function saveEvent(_: State, data: FormData) {
  return act(async (db) => {
    await db.insert(s.agendaEvents).values({
      title: required(text(data, 'title'), 'o título'),
      date: required(text(data, 'date'), 'a data'),
    });
  });
}

export async function toggleEvent(_: State, data: FormData) {
  return act(async (db) => {
    const id = num(data, 'id');
    if (text(data, 'remove')) await db.delete(s.agendaEvents).where(eq(s.agendaEvents.id, id));
    else await db.update(s.agendaEvents).set({ done: text(data, 'done') === '1' }).where(eq(s.agendaEvents.id, id));
  });
}

function pluggy() {
  const client = clientFromEnv();
  if (!client) throw new Error('Preencha PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET no .env.local e reinicie o app');
  return client;
}

export async function addConnection(_: State, data: FormData) {
  return act(async (db) => {
    const itemId = required(text(data, 'itemId'), 'o itemId');
    if (!(await connectionByItem(db, itemId))) {
      await db.insert(s.connections).values({ itemId, name: 'Banco' });
    }
    const connection = (await connectionByItem(db, itemId))!;
    return syncMessage(await syncConnection(db, pluggy(), connection.id));
  });
}

/** Banco escolhido à mão; vazio volta para a detecção automática. */
export async function chooseBank(_: State, data: FormData) {
  return act(async (db) => {
    const id = num(data, 'id');
    const name = text(data, 'bank');
    const client = clientFromEnv();
    const fields = name && client ? await bankFields(client, name) : { bankName: name || null, bankLogo: null, bankColor: null };
    await db.update(s.connections).set({ ...fields, bankLocked: Boolean(name) }).where(eq(s.connections.id, id));
  });
}

export async function removeConnection(_: State, data: FormData) {
  return act(async (db) => {
    // contas e lançamentos importados continuam no app
    await db.delete(s.connections).where(eq(s.connections.id, num(data, 'id')));
  });
}

export async function syncNow(_: State, data: FormData) {
  return act(async (db) => {
    const client = pluggy();
    const id = num(data, 'id');
    if (text(data, 'refresh')) {
      const [c] = await db.select().from(s.connections).where(eq(s.connections.id, id));
      await client.refresh(c!.itemId);
      return 'Atualização pedida ao banco. Sincronize de novo em alguns minutos.';
    }
    return syncMessage(await syncConnection(db, client, id));
  });
}

/** Ao abrir o app: sincroniza conexões paradas há mais de 6 horas. */
export async function autoSync(): Promise<void> {
  const client = clientFromEnv();
  if (!client) return;
  const db = await getDb();
  const stale = (await db.select().from(s.connections)).filter(
    (c) => !c.lastSyncAt || Date.now() - Date.parse(c.lastSyncAt) > 6 * 3_600_000,
  );
  for (const c of stale) await syncConnection(db, client, c.id).catch(() => 0);
  if (stale.length) revalidatePath('/', 'layout');
}

export async function doSetSalary(_: State, data: FormData) {
  return act((db) => planning.setSalary(db, num(data, 'recurrenceId')));
}

export async function doCreateSalary(_: State, data: FormData) {
  return act((db) => {
    const amountCents = money(data, 'amount');
    if (amountCents <= 0) throw new Error('Informe o valor do salário');
    return planning.createSalary(db, { amountCents, date: required(text(data, 'date'), 'a data'), accountId: num(data, 'accountId') });
  });
}

export async function doMoveToSalary(_: State, data: FormData) {
  return act((db) => planning.moveToSalary(db, num(data, 'entryId'), num(data, 'salaryEntryId') || null));
}

export async function doSetAiSetting(_: State, data: FormData) {
  return act((db) => setAiSetting(db, text(data, 'feature') as AiFeature, text(data, 'on') === '1'));
}

export async function doEnablePairing(_: State, data: FormData) {
  return act(() => enablePairing(text(data, 'host')));
}

export async function doDisablePairing() {
  return act(() => disablePairing());
}

export async function doRestoreBackup(_: State, data: FormData) {
  return act(async (db) => {
    const file = data.get('file');
    if (!(file instanceof File) || !file.size) throw new Error('Escolha o arquivo de backup');
    await restoreBackup(db, new Uint8Array(await file.arrayBuffer()));
    return 'Backup importado';
  });
}
