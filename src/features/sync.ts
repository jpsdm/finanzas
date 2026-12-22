import { and, eq } from 'drizzle-orm';
import type { Database } from '@/db/client';
import * as s from '@/db/schema';
import { addDays, monthOf, toSaoPauloDate, today } from '@/domain/dates';
import { httpClient, type PluggyAccount, type PluggyClient, type PluggyItem, type PluggyTransaction } from '@/pluggy/client';
import { mockClient } from '@/pluggy/mock';
import { bankByName, detectBank } from '@/domain/banks';
import { closingDateOf, isCardPayment } from '@/domain/rules';
import { invoiceMonthOfEntry } from './entries';
import { createEntryFromBank, markAsTransfer, reconcile } from './reconciliation';
import { classifierFromEnv, type Classifier } from '@/ai/client';
import { categorize, type CategorizeResult } from './categorize';
import { groupImportedInstallments } from './installments';
import { linkPix } from './pix';
import { aiSettings } from './settings';

export function clientFromEnv(): PluggyClient | null {
  if (process.env.PLUGGY_MOCK === '1') return mockClient();
  const { PLUGGY_CLIENT_ID: id, PLUGGY_CLIENT_SECRET: secret } = process.env;
  return id && secret ? httpClient(id, secret) : null;
}

const cents = (value: number) => Math.round(value * 100);
const day = (iso: string) => Number(iso.slice(8, 10));

/** negativo = saiu dinheiro (ou gasto no cartão) */
const signed = (t: PluggyTransaction) => (t.type === 'DEBIT' ? -1 : 1) * Math.abs(cents(t.amount));

async function upsertAccount(db: Database, connectionId: number, remote: PluggyAccount) {
  const kind = remote.type === 'CREDIT' ? ('card' as const) : ('account' as const);
  const all = await db.select().from(s.accounts);
  // após reautorizar, o banco volta com ids novos: reaproveita pelo número
  const local =
    all.find((a) => a.pluggyAccountId === remote.id) ??
    all.find((a) => a.pluggyAccountId && a.kind === kind && remote.number && a.number === remote.number);
  const credit = remote.creditData;
  const data = {
    connectionId,
    pluggyAccountId: remote.id,
    number: remote.number ?? null,
    bankBalanceCents: kind === 'card' ? cents(credit?.availableCreditLimit ?? 0) : cents(remote.balance),
    limitCents: credit?.creditLimit ? cents(credit.creditLimit) : null,
  };
  if (local) {
    await db.update(s.accounts).set(data).where(eq(s.accounts.id, local.id));
    return { ...local, ...data };
  }
  const [row] = await db
    .insert(s.accounts)
    .values({
      ...data,
      kind,
      name: remote.marketingName || remote.name,
      closingDay: kind === 'card' ? day(credit?.balanceCloseDate ?? '2000-01-01') : null,
      dueDay: kind === 'card' ? day(credit?.balanceDueDate ?? '2000-01-10') : null,
    })
    .returning();
  return row!;
}

async function importTransactions(
  db: Database,
  account: typeof s.accounts.$inferSelect,
  remote: PluggyTransaction[],
  dateFrom: string,
  billMonths: Map<string, string>,
) {
  const known = await db.select().from(s.bankTransactions).where(eq(s.bankTransactions.accountId, account.id));
  const remoteIds = new Set(remote.map((t) => t.id));
  const byId = new Map(known.map((k) => [k.pluggyId, k]));
  const orphans = known.filter((k) => !remoteIds.has(k.pluggyId));
  let created = 0;

  for (const t of remote) {
    const data = {
      pluggyId: t.id,
      providerId: t.providerId ?? null,
      accountId: account.id,
      date: toSaoPauloDate(t.date),
      amountCents: signed(t),
      description: t.description,
      status: t.status ?? 'POSTED',
      installmentNumber: t.creditCardMetadata?.installmentNumber ?? null,
      installmentTotal: t.creditCardMetadata?.totalInstallments ?? null,
    };
    let existing = byId.get(t.id);
    if (!existing) {
      // mesma transação com id novo (reconexão ou troca de id do banco)
      const i = orphans.findIndex(
        (o) =>
          (data.providerId && o.providerId === data.providerId) ||
          (o.date === data.date && o.amountCents === data.amountCents && o.description === data.description),
      );
      // a confirmação costuma mudar o id e o dia da pendente: reaproveita, para não perder o que você editou
      const j =
        i >= 0
          ? i
          : orphans.findIndex(
              (o) =>
                o.status === 'PENDING' &&
                o.amountCents === data.amountCents &&
                o.description === data.description &&
                Math.abs(Date.parse(o.date) - Date.parse(data.date)) <= 3 * 86_400_000,
            );
      if (j >= 0) existing = orphans.splice(j, 1)[0];
    }
    let billMonth = billMonths.get(t.creditCardMetadata?.billId ?? '');
    // compra pendente feita depois do fechamento não entra na fatura fechada, mesmo que o banco a ligue a ela
    if (data.status === 'PENDING' && account.kind === 'card' && data.amountCents < 0) {
      const computed = await invoiceMonthOfEntry(db, { type: 'expense', date: data.date, accountId: account.id });
      const [current] = existing?.entryId ? await db.select().from(s.entries).where(eq(s.entries.id, existing.entryId)) : [];
      const month = billMonth ?? current?.invoiceMonth;
      if (computed) billMonth = month && month > computed ? month : computed;
    }

    if (existing) {
      await db.update(s.bankTransactions).set(data).where(eq(s.bankTransactions.id, existing.id));
      // só fatos do banco; descrição e categoria editadas por você ficam
      const changed = existing.amountCents !== data.amountCents || existing.date !== data.date;
      if (existing.entryId && (changed || billMonth)) {
        await db
          .update(s.entries)
          .set({
            ...(changed ? { amountCents: Math.abs(data.amountCents), date: data.date } : {}),
            ...(billMonth ? { invoiceMonth: billMonth } : {}),
          })
          .where(and(eq(s.entries.id, existing.entryId), eq(s.entries.source, 'bank')));
      }
      continue;
    }

    // o crédito do pagamento de fatura no cartão não é receita nem estorno
    const isPayment =
      account.kind === 'card' &&
      data.amountCents > 0 &&
      (t.operationType === 'PAGAMENTO_FATURA' || isCardPayment(t.description));
    // tudo ou nada: uma transação salva sem lançamento nunca mais apareceria
    await db.transaction(async (tx) => {
      const [bank] = await tx
        .insert(s.bankTransactions)
        .values({ ...data, isPayment })
        .returning();
      if (isPayment) return;
      const entryId = await createEntryFromBank(tx, bank!);
      if (billMonth) await tx.update(s.entries).set({ invoiceMonth: billMonth }).where(eq(s.entries.id, entryId));
      await tx.update(s.bankTransactions).set({ entryId }).where(eq(s.bankTransactions.id, bank!.id));
      created++;
    });
  }

  // pendentes que sumiram do banco: remove, a menos que você já tenha usado o lançamento
  for (const gone of orphans.filter((o) => o.status === 'PENDING' && o.date >= dateFrom)) {
    if (!gone.entryId) continue;
    const used = await db.select().from(s.shares).where(eq(s.shares.entryId, gone.entryId));
    const settled = await db.select().from(s.settlements).where(eq(s.settlements.incomeEntryId, gone.entryId));
    if (used.length || settled.length) continue;
    await db.delete(s.entries).where(eq(s.entries.id, gone.entryId));
    await db.delete(s.bankTransactions).where(eq(s.bankTransactions.id, gone.id));
  }
  return created;
}

/** Liga a saída da conta ao pagamento recebido no cartão. */
async function detectCardPayments(db: Database) {
  const cards = (await db.select().from(s.accounts).where(eq(s.accounts.kind, 'card'))).map((c) => c.id);
  if (!cards.length) return;
  const credits = await db.select().from(s.bankTransactions).where(eq(s.bankTransactions.isPayment, true));
  for (const credit of credits) {
    const near = (date: string) => Math.abs(Date.parse(date) - Date.parse(credit.date)) <= 5 * 86_400_000;
    const debits = await db
      .select({ bank: s.bankTransactions, entry: s.entries })
      .from(s.bankTransactions)
      .innerJoin(s.entries, eq(s.bankTransactions.entryId, s.entries.id))
      .where(and(eq(s.entries.type, 'expense'), eq(s.bankTransactions.amountCents, -credit.amountCents)));
    const debit = debits.find((d) => !cards.includes(d.bank.accountId) && near(d.bank.date));
    if (!debit) continue;
    const reconciled = new Set((await db.select().from(s.reconciliations)).map((r) => r.entryId));
    const transfers = (await db.select().from(s.entries).where(eq(s.entries.type, 'transfer'))).filter(
      (t) => t.toAccountId === credit.accountId && t.amountCents === credit.amountCents && near(t.date),
    );
    // já informado à mão: junta os dois; já resolvido: não mexe
    const manual = transfers.find((t) => t.source === 'manual' && !reconciled.has(t.id) && t.accountId === debit.bank.accountId);
    if (manual) await reconcile(db, debit.bank.id, manual.id);
    // sozinho, não converte o que você já decidiu (categoria, ou "não é transferência")
    else if (!transfers.length && debit.entry.categorySource !== 'user') await markAsTransfer(db, debit.entry.id, credit.accountId);
  }
}

async function billMonthsFor(db: Database, client: PluggyClient, card: typeof s.accounts.$inferSelect, accountId: string, billIds: string[], now: string) {
  const load = async () => new Map((await db.select().from(s.bills)).map((b) => [b.pluggyId, b]));
  let known = await load();
  const stale = billIds.filter((id) => {
    const bill = known.get(id);
    if (!bill) return true;
    // fatura aberta com mês conhecido só é consultada de novo depois de fechar (limite mensal do /bills)
    const closed = bill.month && closingDateOf(bill.month, card.closingDay ?? 1, card.dueDay ?? 1) <= now;
    return (!bill.month || (bill.totalCents === null && Boolean(closed))) && bill.checkedAt < now;
  });
  if (stale.length) {
    // sem resposta, o mês é calculado pelas datas e tentamos de novo outro dia
    const bills = await client.bills(accountId).catch(() => []);
    const found = new Map(bills.map((b) => [b.id, b]));
    for (const pluggyId of new Set([...found.keys(), ...stale])) {
      const bill = found.get(pluggyId);
      // falha na consulta não apaga o mês que já se sabia
      const month = bill ? monthOf(bill.dueDate) : (known.get(pluggyId)?.month ?? null);
      // total só vale depois de fechada; o que já foi gravado não é trocado
      const closed = month && closingDateOf(month, card.closingDay ?? 1, card.dueDay ?? 1) <= now;
      const totalCents = known.get(pluggyId)?.totalCents ?? (closed && bill?.totalAmount != null ? cents(bill.totalAmount) : null);
      const row = { pluggyId, month, checkedAt: now, accountId: card.id, totalCents };
      await db.insert(s.bills).values(row).onConflictDoUpdate({ target: s.bills.pluggyId, set: row });
    }
    known = await load();
  }
  return new Map([...known.values()].flatMap((b) => (b.month ? [[b.pluggyId, b.month] as const] : [])));
}

/** Banco da conexão. No Meu Pluggy o conector é genérico, então olha as contas. */
async function identifyBank(client: PluggyClient, item: PluggyItem, accounts: PluggyAccount[]) {
  const generic = /meu\s*pluggy/i.test(item.connector?.name ?? '');
  const name = generic
    ? detectBank({
        names: accounts.flatMap((a) => [a.marketingName, a.name]),
        transferNumbers: accounts.map((a) => a.bankData?.transferNumber),
      })?.name
    : item.connector?.name;
  if (!name) return {};
  return bankFields(client, name, generic ? undefined : item.connector);
}

/** Nome, logo e cor para gravar na conexão. */
export async function bankFields(client: PluggyClient, name: string, known?: { imageUrl?: string | null; primaryColor?: string | null }) {
  let source = known;
  if (!source?.imageUrl) {
    const list = await client.connectors().catch(() => []);
    const wanted = bankByName(name)?.name;
    source =
      list.find((c) => c.name.toLowerCase() === name.toLowerCase()) ??
      list.find((c) => wanted && bankByName(c.name)?.name === wanted) ??
      source;
  }
  return {
    bankName: name,
    bankLogo: source?.imageUrl ?? null,
    bankColor: source?.primaryColor ? `#${source.primaryColor.replace('#', '')}` : (bankByName(name)?.color ?? null),
  };
}

export type SyncResult = CategorizeResult & { created: number };

export function syncMessage(r: SyncResult): string {
  const done = [r.history && `${r.history} pelo histórico`, r.ai && `${r.ai} pela IA`].filter(Boolean).join(' e ');
  return [
    `${r.created} lançamentos novos`,
    done && `categorizados ${done}`,
    r.pending && `${r.pending} sem categoria`,
    r.warning,
  ]
    .filter(Boolean)
    .join(', ');
}

/** Depois de importar: junta parcelas e categoriza o que for desta conexão. */
async function organize(db: Database, connectionId: number, classify: Classifier | null): Promise<CategorizeResult> {
  const accounts = await db.select().from(s.accounts).where(eq(s.accounts.connectionId, connectionId));
  const ids = accounts.map((a) => a.id);
  try {
    await groupImportedInstallments(db, ids);
    await linkPix(db);
    const { categorize: useAi } = await aiSettings(db);
    return await categorize(db, ids, useAi ? classify : null, useAi);
  } catch (error) {
    // a importação já foi salva: isso não vira erro da conexão
    return { history: 0, ai: 0, pending: 0, warning: `não foi possível categorizar (${(error as Error).message})` };
  }
}

// no globalThis: a tarefa automática e os botões precisam enxergar a mesma fila
const shared = globalThis as unknown as { finanzasSyncing?: Map<number, Promise<SyncResult>> };
const running = (shared.finanzasSyncing ??= new Map<number, Promise<SyncResult>>());

/** Uma sincronização por conexão de cada vez. */
export function syncConnection(
  db: Database,
  client: PluggyClient,
  connectionId: number,
  now = today(),
  classify = classifierFromEnv(),
): Promise<SyncResult> {
  const current = running.get(connectionId);
  if (current) return current;
  const next = runSync(db, client, connectionId, now)
    .then(async (created) => ({ created, ...(await organize(db, connectionId, classify)) }))
    .finally(() => running.delete(connectionId));
  running.set(connectionId, next);
  return next;
}
async function runSync(db: Database, client: PluggyClient, connectionId: number, now = today()) {
  const [connection] = await db.select().from(s.connections).where(eq(s.connections.id, connectionId));
  if (!connection) throw new Error('Conexão não encontrada');
  try {
    const item = await client.item(connection.itemId);
    if (item.error?.code === 'USER_AUTHORIZATION_EXPIRED') {
      throw new Error('Autorização expirada: reconecte o banco no Meu Pluggy');
    }
    // primeira vez: 12 meses; depois, 90 dias para pegar pendentes que mudaram
    const dateFrom = addDays(now, connection.lastSyncAt ? -90 : -365);
    let created = 0;
    const remotes = await client.accounts(connection.itemId);
    let bank: Partial<Awaited<ReturnType<typeof bankFields>>> = connection.bankLocked ? {} : await identifyBank(client, item, remotes);
    // falha ao buscar a lista de logos não apaga o que já foi salvo
    if (!bank.bankLogo && bank.bankName === connection.bankName) bank = {};
    for (const remote of remotes) {
      const account = await upsertAccount(db, connection.id, remote);
      const transactions = await client.transactions(remote.id, dateFrom);
      const billIds = transactions.flatMap((t) => (t.creditCardMetadata?.billId ? [t.creditCardMetadata.billId] : []));
      const billMonths =
        account.kind === 'card' && billIds.length
          ? await billMonthsFor(db, client, account, remote.id, [...new Set(billIds)], now)
          : new Map<string, string>();
      created += await importTransactions(db, account, transactions, dateFrom, billMonths);
    }
    await detectCardPayments(db);
    await db
      .update(s.connections)
      .set({
        name: item.connector?.name ?? connection.name,
        ...bank,
        status: item.status ?? null,
        lastSyncAt: new Date().toISOString(),
        lastError: null,
      })
      .where(eq(s.connections.id, connection.id));
    return created;
  } catch (error) {
    await db
      .update(s.connections)
      .set({ lastError: (error as Error).message })
      .where(eq(s.connections.id, connection.id));
    throw error;
  }
}
