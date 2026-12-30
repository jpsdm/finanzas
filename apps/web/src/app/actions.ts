'use server';

import { disablePairing, enablePairing, forgetDevice, syncDevice } from '@/features/sync-server';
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
import { markAsTransfer, reconcile, undoReconciliation, unmarkTransfer } from '@finanzas/core/features/reconciliation';
import { copyBudgets, loadAll, setBudget } from '@finanzas/core/features/reports';
import { chatFromEnv } from '@finanzas/core/ai/client';
import { suggestPlan, type Plan } from '@finanzas/core/features/advisor';
import { analyzeReport, loadReport } from '@finanzas/core/features/risk';
import { chargeOnly, forgive, settle, undoSettlements } from '@finanzas/core/features/sharing';
import * as manage from '@finanzas/core/features/manage';
import { bankFields, clientFromEnv, syncConnection, syncMessage } from '@finanzas/core/features/sync';
import { resetAll, restoreBackup } from '@/features/backup';
import { disableMcp, newMcpToken } from '@/features/mcp-access';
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

export async function saveEntry(_: State, data: FormData) {
  return act(async (db) => {
    // o campo de dinheiro não existe em séries: aí não se mexe no que está gravado
    const paidBy = (suffix: string) => ({
      amountCents: money(data, `share_${suffix}`),
      cashCents: data.has(`cash_${suffix}`) ? money(data, `cash_${suffix}`) : undefined,
      cover: text(data, `cover_${suffix}`) || undefined,
    });
    // nomes em pílulas mais o que ficou digitado sem confirmar
    const fresh = [
      ...data.getAll('newPerson').map((name, i) => ({ name: String(name).trim(), ...paidBy(`new_${i}`) })),
      ...text(data, 'newPersonDraft')
        .split(/[,;\n]/)
        .map((name) => ({ name: name.trim(), amountCents: 0 })),
    ].filter((x) => x.name);
    const newTags: number[] = [];
    for (const name of data.getAll('newTag').map(String)) newTags.push(await manage.createTag(db, name));
    await manage.saveEntry(db, {
      id: num(data, 'id') || undefined,
      type: text(data, 'type') as ledger.EntryType,
      description: text(data, 'description'),
      amountCents: money(data, 'amount'),
      date: text(data, 'date'),
      accountId: num(data, 'accountId'),
      toAccountId: num(data, 'toAccountId') || null,
      categoryId: num(data, 'categoryId') || null,
      paid: data.has('paid'),
      notes: text(data, 'notes'),
      invoiceMonth: text(data, 'invoiceMonth'),
      tagIds: [...new Set([...data.getAll('tag').map(Number), ...newTags])],
      people: [...data.getAll('person').map((id) => ({ personId: Number(id), ...paidBy(String(id)) })), ...fresh],
      scope: (text(data, 'scope') || 'one') as ledger.Scope,
      mode: (text(data, 'mode') || 'once') as 'once',
      installments: num(data, 'installments'),
      frequency: (text(data, 'frequency') || 'monthly') as 'monthly',
      repeatUntil: text(data, 'repeatUntil'),
      categoryTouched: data.has('categoryTouched'),
      categoryHint: (text(data, 'categoryHint') || undefined) as 'history' | 'ai' | undefined,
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
  return act((db) =>
    manage.receiveShare(db, num(data, 'shareId'), num(data, 'incomeEntryId'), {
      forgiveRest: text(data, 'rest') === 'forgive',
      coverPersonId: num(data, 'cover') || undefined,
    }),
  );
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
  return act((db) =>
    manage.payInvoice(db, {
      cardId: num(data, 'cardId'),
      accountId: num(data, 'accountId'),
      amountCents: money(data, 'amount'),
      date: text(data, 'date'),
      month: text(data, 'month'),
    }),
  );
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
      forgiveRest: text(data, 'rest') === 'forgive',
      coverPersonId: num(data, 'cover') || undefined,
    });
  });
}

export async function doForgive(_: State, data: FormData) {
  return act((db) => forgive(db, num(data, 'shareId')));
}

export async function doChargeOnly(_: State, data: FormData) {
  return act((db) => chargeOnly(db, num(data, 'shareId'), money(data, 'keep')));
}

export async function doUndoSettle(_: State, data: FormData) {
  return act((db) => undoSettlements(db, num(data, 'shareId')));
}

export async function saveAccount(_: State, data: FormData) {
  return act((db) =>
    manage.saveAccount(db, {
      id: num(data, 'id') || undefined,
      kind: text(data, 'kind') as 'account' | 'card',
      name: text(data, 'name'),
      color: text(data, 'color'),
      openingBalanceCents: money(data, 'opening'),
      closingDay: num(data, 'closingDay'),
      dueDay: num(data, 'dueDay'),
      limitCents: money(data, 'limit'),
    }),
  );
}

export async function archiveAccount(_: State, data: FormData) {
  return act(async (db) => void (await manage.archiveAccount(db, num(data, 'id'), text(data, 'archived') === '1')));
}

export async function saveCategory(_: State, data: FormData) {
  return act((db) =>
    manage.saveCategory(db, {
      id: num(data, 'id') || undefined,
      name: text(data, 'name'),
      type: text(data, 'type') as 'expense' | 'income',
      color: text(data, 'color'),
      parentId: num(data, 'parentId') || null,
      icon: text(data, 'icon'),
    }),
  );
}

export async function archiveCategory(_: State, data: FormData) {
  return act(async (db) => void (await manage.archiveCategory(db, num(data, 'id'), text(data, 'archived') === '1')));
}

export async function doMcp(_: State, data: FormData) {
  return act(async () => void (text(data, 'on') === '1' ? await newMcpToken() : await disableMcp()));
}

export async function removeCategory(_: State, data: FormData) {
  return act((db) => manage.deleteCategory(db, num(data, 'id'), text(data, 'mode') === 'delete' ? 'delete' : 'keep'));
}

/** Tira o nome das sugestões, sem sair do formulário. */
export async function doForgetPerson(id: number): Promise<{ error?: string }> {
  const state = await act((db) => manage.forgetPerson(db, id));
  return { error: state.error };
}

export async function saveTag(_: State, data: FormData) {
  return act(async (db) => void (await manage.createTag(db, text(data, 'name'))));
}

export async function removeTag(_: State, data: FormData) {
  return act(async (db) => void (await manage.removeTag(db, num(data, 'id'))));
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

/** Manda para a IA só o resumo numérico do score; nada é salvo. */
export async function analyzeScore(): Promise<{ analysis?: { summary: string; actions: string[] }; error?: string }> {
  try {
    const chat = chatFromEnv(90_000);
    if (!chat) throw new Error('Configure AI_MODEL e AI_API_KEY no .env.local para usar a análise');
    const db = await getDb();
    if (!(await aiSettings(db)).health) throw new Error('A análise por IA está desligada em Configurações');
    return { analysis: await analyzeReport(await loadReport(db, await loadAll(db), today()), chat) };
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
  return act(async (db) => manage.saveEvent(db, text(data, 'title'), required(text(data, 'date'), 'a data')));
}

export async function toggleEvent(_: State, data: FormData) {
  return act(async (db) => {
    const id = num(data, 'id');
    if (text(data, 'remove')) await manage.removeEvent(db, id);
    else await manage.setEventDone(db, id, text(data, 'done') === '1');
  });
}

function pluggy() {
  const client = clientFromEnv();
  if (!client) throw new Error('Preencha PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET no .env.local e reinicie o app');
  return client;
}

export async function addConnection(_: State, data: FormData) {
  return act(async (db) => {
    const connection = await manage.connectionFor(db, text(data, 'itemId'));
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
  return act(async (db) => void (await manage.removeConnection(db, num(data, 'id'))));
}

export async function syncNow(_: State, data: FormData) {
  return act(async (db) => syncMessage(await syncConnection(db, pluggy(), num(data, 'id'))));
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

export async function doForgetDevice(_: State, data: FormData) {
  return act(() => forgetDevice(text(data, 'device')));
}

export async function doSyncDevice(_: State, data: FormData) {
  return act(() => syncDevice(text(data, 'device')));
}

export async function doDisablePairing() {
  return act(() => disablePairing());
}

export async function doResetAccount() {
  return act(async (db) => {
    // antes de apagar: nenhum aparelho pode sincronizar no meio e levar a limpeza junto
    const { savedAt } = await resetAll(db, disablePairing);
    return `Conta limpa. Cópia de antes em ${savedAt}`;
  });
}

export async function doRestoreBackup(_: State, data: FormData) {
  return act(async (db) => {
    const file = data.get('file');
    if (!(file instanceof File) || !file.size) throw new Error('Escolha o arquivo de backup');
    await restoreBackup(db, new Uint8Array(await file.arrayBuffer()));
    return 'Backup importado';
  });
}
