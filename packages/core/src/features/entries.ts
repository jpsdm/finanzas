import { idFor } from '../db/ids';
import { and, eq, gte, inArray, or } from 'drizzle-orm';
import type { Database, Db } from '@finanzas/core/db/types';
import * as s from '@finanzas/core/db/schema';
import { addDays, addMonths, addMonthsToDate, dateInMonth, diffDays, monthOf, today } from '@finanzas/core/domain/dates';
import { splitCents } from '@finanzas/core/domain/money';
import { allocateShares, buildInstallments, invoiceMonthFor, occurrenceDates, type Frequency } from '@finanzas/core/domain/rules';

export type Entry = typeof s.entries.$inferSelect;
export type EntryType = Entry['type'];
export type Scope = 'one' | 'following' | 'all';

export type EntryInput = {
  type: EntryType;
  description: string;
  /** valor total; em parcelamento é dividido entre as parcelas */
  amountCents: number;
  date: string;
  accountId: number;
  toAccountId?: number | null;
  categoryId?: number | null;
  paid?: boolean;
  notes?: string | null;
  invoiceMonth?: string | null;
  installments?: number;
  /** categoria sugerida e não tocada: não conta como decisão sua */
  categorySource?: 'history' | 'ai';
  repeat?: Frequency | null;
  repeatUntil?: string | null;
  tagIds?: number[];
  /** quanto cada pessoa vai te reembolsar (do valor total) */
  shares?: { personId: number; amountCents: number }[];
  /** dinheiro já entregue; ausente = não mexer no que está gravado */
  cash?: Cash[];
};

/** `payerId` entregou `cents` para quitar a parte de `personId`. */
export type Cash = { personId: number; payerId: number; cents: number };

async function accountOf(db: Db, id: number) {
  const [account] = await db.select().from(s.accounts).where(eq(s.accounts.id, id));
  if (!account) throw new Error('Conta não encontrada');
  return account;
}

/** Fatura em que o lançamento cai: compra no cartão ou pagamento (transferência) para ele. */
export async function invoiceMonthOfEntry(
  db: Db,
  e: { type: EntryType; date: string; accountId: number; toAccountId?: number | null },
): Promise<string | null> {
  const card = await accountOf(db, e.type === 'transfer' ? (e.toAccountId ?? e.accountId) : e.accountId);
  if (card.kind !== 'card' || !card.closingDay || !card.dueDay) return null;
  const month = invoiceMonthFor(e.date, card.closingDay, card.dueDay);
  // um pagamento quita a última fatura fechada, não a que está aberta
  return e.type === 'transfer' ? addMonths(month, -1) : month;
}

/** Marca a categoria como decisão sua, que a categorização automática respeita. */
export const chosen = (categoryId: number | null | undefined) =>
  categoryId ? { categorySource: 'user' as const, categorySetAt: new Date().toISOString() } : {};

function validate(input: EntryInput) {
  if (!input.description.trim()) throw new Error('Informe a descrição');
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) throw new Error('Informe um valor maior que zero');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) throw new Error('Data inválida');
  if (input.type === 'transfer' && (!input.toAccountId || input.toAccountId === input.accountId)) {
    throw new Error('Escolha a conta de destino');
  }
  const shared = (input.shares ?? []).reduce((sum, x) => sum + x.amountCents, 0);
  if (input.shares?.length && input.type !== 'expense') throw new Error('Só despesas podem ser divididas');
  if (input.shares?.some((x) => x.amountCents <= 0) || shared > input.amountCents) {
    throw new Error('A soma dos reembolsos não pode passar do valor da compra');
  }
  if (input.installments && input.installments > 1 && input.repeat) {
    throw new Error('Escolha parcelar ou repetir, não os dois');
  }
}

export async function createEntry(db: Database, input: EntryInput): Promise<number[]> {
  validate(input);
  if (input.repeat) return createRecurrence(db, input);
  return db.transaction(async (tx) => {
    const count = input.installments && input.installments > 1 ? input.installments : 1;
    const parts = buildInstallments(input.amountCents, count, input.date);
    const groupId = count > 1 ? crypto.randomUUID() : null;
    const account = await accountOf(tx, input.accountId);
    const firstInvoice = input.invoiceMonth || (await invoiceMonthOfEntry(tx, input));
    const ids: number[] = [];
    for (const [i, part] of parts.entries()) {
      const invoiceMonth = firstInvoice ? addMonths(firstInvoice, i) : null;
      const [row] = await tx
        .insert(s.entries)
        .values({
          type: input.type,
          description: input.description.trim(),
          amountCents: part.amountCents,
          date: part.date,
          accountId: input.accountId,
          toAccountId: input.type === 'transfer' ? input.toAccountId : null,
          categoryId: input.type === 'transfer' ? null : (input.categoryId ?? null),
          ...(input.categorySource && input.categoryId
            ? { categorySource: input.categorySource }
            : chosen(input.type === 'transfer' ? null : input.categoryId)),
          // no cartão a compra já aconteceu; em conta, parcelas futuras ficam previstas
          paid: account.kind === 'card' ? true : i === 0 ? (input.paid ?? false) : false,
          invoiceMonth,
          groupId,
          installmentNumber: groupId ? part.number : null,
          installmentTotal: groupId ? part.total : null,
          notes: input.notes || null,
        })
        .returning({ id: s.entries.id });
      ids.push(row!.id);
    }
    await setTags(tx, ids, input.tagIds ?? []);
    await setShares(tx, ids, input.shares ?? [], input.cash, input.date);
    return ids;
  });
}

async function setTags(db: Db, entryIds: number[], tagIds: number[]) {
  if (!entryIds.length) return;
  await db.delete(s.entryTags).where(inArray(s.entryTags.entryId, entryIds));
  if (tagIds.length) {
    await db.insert(s.entryTags).values(entryIds.flatMap((entryId) => tagIds.map((tagId) => ({ entryId, tagId }))));
  }
}

/** Divide a parte de cada pessoa entre as parcelas, sem perder centavos. */
export async function setShares(
  db: Db,
  entryIds: number[],
  people: { personId: number; amountCents: number }[],
  cash?: Cash[],
  date = today(),
) {
  if (!entryIds.length) return;
  // o dinheiro que mudou sai antes, para não travar a redução da parte
  const missing = cash ? await dropChangedCash(db, entryIds, cash) : [];
  // atualiza no lugar: o id da dívida é o que segura os pagamentos já recebidos
  const before = await db.select().from(s.shares).where(inArray(s.shares.entryId, entryIds));
  const paid = new Map<number, number>();
  if (before.length) {
    const settled = await db.select().from(s.settlements).where(inArray(s.settlements.shareId, before.map((b) => b.id)));
    for (const x of settled) paid.set(x.shareId, (paid.get(x.shareId) ?? 0) + x.amountCents);
  }
  const rows = await db.select().from(s.entries).where(inArray(s.entries.id, entryIds));
  const room = new Map(rows.map((r) => [r.id, r.amountCents]));
  const allocated = allocateShares(people.map((p) => p.amountCents), entryIds.map((id) => room.get(id) ?? 0));
  const next = people.flatMap((person, p) =>
    entryIds.map((entryId, i) => ({ entryId, personId: person.personId, amountCents: allocated[p]![i]! })).filter((x) => x.amountCents > 0),
  );
  const same = (a: { entryId: number; personId: number }, b: { entryId: number; personId: number }) =>
    a.entryId === b.entryId && a.personId === b.personId;
  for (const old of before) {
    const kept = next.find((n) => same(n, old));
    const received = paid.get(old.id) ?? 0;
    if ((kept?.amountCents ?? 0) < received) {
      throw new Error('Essa pessoa já pagou parte. Desfaça o recebimento em Reembolsos antes de reduzir ou remover.');
    }
    if (!kept) await db.delete(s.shares).where(eq(s.shares.id, old.id));
    else {
      // o que você já tinha perdoado continua perdoado
      const forgivenCents = Math.min(old.forgivenCents, kept.amountCents - received);
      await db.update(s.shares).set({ amountCents: kept.amountCents, forgivenCents }).where(eq(s.shares.id, old.id));
    }
  }
  const added = next.filter((n) => !before.some((b) => same(n, b)));
  if (added.length) await db.insert(s.shares).values(added);
  if (missing.length) await addCash(db, entryIds, missing, date);
}

/** Dinheiro em mãos destes lançamentos: uma linha por recebimento, com quem devia e quem entregou. */
export async function cashOf(db: Db, entryIds: number[]) {
  const rows = await db
    .select({ x: s.settlements, personId: s.shares.personId })
    .from(s.settlements)
    .innerJoin(s.shares, eq(s.settlements.shareId, s.shares.id))
    .where(inArray(s.shares.entryId, entryIds));
  return rows
    .filter((r) => !r.x.incomeEntryId)
    .map(({ x, personId }) => ({ id: x.id, personId, payerId: x.payerId ?? personId, cents: x.amountCents }));
}

/** Apaga o dinheiro que deixou de valer e devolve o que falta gravar. O que não mudou fica, com a data. */
async function dropChangedCash(db: Db, entryIds: number[], wanted: Cash[]) {
  const current = await cashOf(db, entryIds);
  const key = (c: Cash) => `${c.personId}:${c.payerId}`;
  const sum = (list: Cash[], k: string) => list.filter((c) => key(c) === k).reduce((total, c) => total + c.cents, 0);
  const stale = current.filter((c) => sum(current, key(c)) !== sum(wanted, key(c)));
  if (stale.length) await db.delete(s.settlements).where(inArray(s.settlements.id, stale.map((c) => c.id)));
  return wanted.filter((c) => sum(current, key(c)) !== sum(wanted, key(c)));
}

/** Quita as parcelas da mais antiga para a mais nova. */
async function addCash(db: Db, entryIds: number[], cash: Cash[], date: string) {
  const shares = await db.select().from(s.shares).where(inArray(s.shares.entryId, entryIds));
  const settled = await db.select().from(s.settlements).where(inArray(s.settlements.shareId, shares.map((x) => x.id)));
  const paid = (id: number) => settled.filter((x) => x.shareId === id).reduce((sum, x) => sum + x.amountCents, 0);
  const left = new Map(shares.map((x) => [x.id, x.amountCents - paid(x.id)]));
  for (const c of cash) {
    let cents = c.cents;
    for (const share of entryIds.flatMap((id) => shares.filter((x) => x.entryId === id && x.personId === c.personId))) {
      const part = Math.min(cents, left.get(share.id)!);
      if (part <= 0) continue;
      await db.insert(s.settlements).values({ shareId: share.id, amountCents: part, date, payerId: c.payerId === c.personId ? null : c.payerId });
      left.set(share.id, left.get(share.id)! - part);
      cents -= part;
    }
  }
  // quem pagou não tem mais o que ser perdoado
  for (const share of shares) {
    const forgivenCents = Math.max(0, Math.min(share.forgivenCents, left.get(share.id)!));
    if (forgivenCents !== share.forgivenCents) await db.update(s.shares).set({ forgivenCents }).where(eq(s.shares.id, share.id));
  }
}

/** Entrada que deixou de quitar dívidas volta a ficar sem categoria, se foi o app que a marcou. */
export async function releaseIncomes(db: Db, incomeIds: number[]) {
  if (!incomeIds.length) return;
  const still = await db.select().from(s.settlements).where(inArray(s.settlements.incomeEntryId, incomeIds));
  const free = incomeIds.filter((id) => !still.some((x) => x.incomeEntryId === id));
  if (!free.length) return;
  await db
    .update(s.entries)
    .set({ categoryId: null, categorySource: null })
    .where(and(inArray(s.entries.id, free), eq(s.entries.categorySource, 'system')));
}
async function createRecurrence(db: Database, input: EntryInput): Promise<number[]> {
  const [rule] = await db
    .insert(s.recurrences)
    .values({
      type: input.type,
      description: input.description.trim(),
      amountCents: input.amountCents,
      accountId: input.accountId,
      toAccountId: input.type === 'transfer' ? input.toAccountId : null,
      categoryId: input.type === 'transfer' ? null : (input.categoryId ?? null),
      frequency: input.repeat!,
      startDate: input.date,
      endDate: input.repeatUntil || null,
    })
    .returning();
  await materializeRecurrences(db);
  const rows = await db.select().from(s.entries).where(eq(s.entries.recurrenceId, rule!.id)).orderBy(s.entries.date);
  const ids = rows.map((r) => r.id);
  if (ids.length) {
    if (input.paid) await db.update(s.entries).set({ paid: true }).where(eq(s.entries.id, ids[0]!));
    await setTags(db, ids, input.tagIds ?? []);
    // dinheiro entregue vale só para a primeira ocorrência
    for (const [i, entryId] of ids.entries()) await setShares(db, [entryId], input.shares ?? [], i ? undefined : input.cash, input.date);
  }
  return ids;
}

/** Gera as ocorrências das contas fixas até 12 meses à frente. Pode rodar quantas vezes quiser. */
export async function materializeRecurrences(db: Database, now = today()) {
  const until = dateInMonth(addMonths(monthOf(now), 12), 31);
  for (const rule of await db.select().from(s.recurrences)) {
    const existing = await db
      .select()
      .from(s.entries)
      .where(eq(s.entries.recurrenceId, rule.id))
      .orderBy(s.entries.occurrenceDate);
    const have = new Set([...existing.map((e) => e.occurrenceDate), ...rule.skippedDates]);
    const missing = occurrenceDates(rule, until).filter((d) => !have.has(d));
    if (!missing.length) continue;
    const template = existing.at(-1);
    const tags = template ? await db.select().from(s.entryTags).where(eq(s.entryTags.entryId, template.id)) : [];
    const shares = template ? await db.select().from(s.shares).where(eq(s.shares.entryId, template.id)) : [];
    for (const date of missing) {
      const account = await accountOf(db, rule.accountId);
      const [row] = await db
        .insert(s.entries)
        .values({
          id: await idFor(db, s.entries, 'occurrence', rule.id, date),
          type: rule.type,
          description: rule.description,
          amountCents: rule.amountCents,
          date,
          accountId: rule.accountId,
          toAccountId: rule.toAccountId,
          categoryId: rule.categoryId,
          ...chosen(rule.categoryId),
          paid: account.kind === 'card' && date <= now,
          invoiceMonth: await invoiceMonthOfEntry(db, { ...rule, date }),
          recurrenceId: rule.id,
          occurrenceDate: date,
        })
        .onConflictDoNothing()
        .returning({ id: s.entries.id });
      if (!row) continue;
      await setTags(db, [row.id], tags.map((t) => t.tagId));
      await setShares(db, [row.id], shares.map(({ personId, amountCents }) => ({ personId, amountCents })));
    }
  }
}

/** Lançamentos conciliados com o banco ou com reembolso recebido não são alterados em lote. */
async function lockedIds(db: Db, rows: Entry[]) {
  const ids = rows.map((r) => r.id);
  const reconciled = await db.select().from(s.reconciliations).where(inArray(s.reconciliations.entryId, ids));
  const settled = await db
    .select({ entryId: s.shares.entryId })
    .from(s.settlements)
    .innerJoin(s.shares, eq(s.settlements.shareId, s.shares.id))
    .where(inArray(s.shares.entryId, ids));
  return new Set([...reconciled.map((r) => r.entryId), ...settled.map((r) => r.entryId)]);
}

/** As linhas da série alcançadas pelo escopo, pagas ou não. */
async function seriesRows(db: Db, entry: Entry, scope: Scope): Promise<Entry[]> {
  const series = entry.recurrenceId
    ? eq(s.entries.recurrenceId, entry.recurrenceId)
    : entry.groupId
      ? eq(s.entries.groupId, entry.groupId)
      : null;
  if (scope === 'one' || !series) return [entry];
  // parcelas do banco podem ter todas a data da compra: vale o número
  const after =
    !entry.recurrenceId && entry.installmentNumber
      ? gte(s.entries.installmentNumber, entry.installmentNumber)
      : gte(s.entries.date, entry.date);
  const where = scope === 'following' ? and(series, after) : series;
  return db.select().from(s.entries).where(where).orderBy(s.entries.date);
}

export async function scoped(db: Db, entry: Entry, scope: Scope): Promise<Entry[]> {
  const rows = await seriesRows(db, entry, scope);
  if (rows.length === 1 && rows[0]!.id === entry.id) return rows;
  const locked = await lockedIds(db, rows);
  // em cartão tudo nasce "pago", então só a conciliação trava
  const cards = new Set(
    (await db.select().from(s.accounts).where(eq(s.accounts.kind, 'card'))).map((a) => a.id),
  );
  return rows.filter(
    (r) => r.id === entry.id || (!locked.has(r.id) && (!r.paid || r.source === 'bank' || cards.has(r.accountId))),
  );
}

export type EntryPatch = Partial<
  Pick<Entry, 'description' | 'amountCents' | 'date' | 'accountId' | 'categoryId' | 'paid' | 'notes' | 'invoiceMonth'>
> & { tagIds?: number[]; shares?: { personId: number; amountCents: number }[]; cash?: Cash[] };

/** `amountCents`, `date` e `shares` se referem à ocorrência/parcela editada. */
export async function updateEntry(db: Database, id: number, patch: EntryPatch, scope: Scope = 'one') {
  await db.transaction(async (tx) => {
    const [entry] = await tx.select().from(s.entries).where(eq(s.entries.id, id));
    if (!entry) throw new Error('Lançamento não encontrado');
    if (patch.amountCents !== undefined && patch.amountCents <= 0) throw new Error('Informe um valor maior que zero');
    const { tagIds, shares, cash, date, paid, invoiceMonth, ...common } = patch;
    const targets = await scoped(tx, entry, scope);
    const dateChanged = date !== undefined && date !== entry.date;
    const [rule] = entry.recurrenceId
      ? await tx.select().from(s.recurrences).where(eq(s.recurrences.id, entry.recurrenceId))
      : [];
    const shift = (from: string) => {
      if (rule?.frequency === 'weekly') return addDays(from, diffDays(date!, entry.date));
      const offset =
        (Number(from.slice(0, 4)) - Number(entry.date.slice(0, 4))) * 12 +
        Number(from.slice(5, 7)) -
        Number(entry.date.slice(5, 7));
      return addMonthsToDate(date!, offset);
    };
    for (const target of targets) {
      const isSelf = target.id === entry.id;
      const next: Partial<Entry> = { ...common };
      // nas outras parcelas do banco, valor, data e conta são os do extrato
      const fixed = !isSelf && target.source === 'bank';
      if (fixed) {
        delete next.amountCents;
        delete next.accountId;
      }
      // escolher a categoria (inclusive nenhuma) é uma decisão sua
      if (common.categoryId !== undefined) {
        next.categorySource = 'user';
        next.categorySetAt = new Date().toISOString();
      }
      if (dateChanged && !fixed) next.date = isSelf ? date : shift(target.date);
      if (isSelf && paid !== undefined) next.paid = paid;
      // no cartão não existe "previsto": quem controla é o pagamento da fatura
      if ((await accountOf(tx, next.accountId ?? target.accountId)).kind === 'card') next.paid = true;
      const merged = { ...target, ...next };
      if (!fixed && (dateChanged || patch.accountId !== undefined)) next.invoiceMonth = await invoiceMonthOfEntry(tx, merged);
      if (isSelf && invoiceMonth && invoiceMonth !== entry.invoiceMonth) next.invoiceMonth = invoiceMonth;
      const newShares = shares?.reduce((sum, x) => sum + x.amountCents, 0);
      const current = await tx.select().from(s.shares).where(eq(s.shares.entryId, target.id));
      const owed = newShares ?? current.reduce((sum, x) => sum + x.amountCents, 0);
      if (owed > merged.amountCents) throw new Error('A soma dos reembolsos não pode passar do valor da compra');
      if (Object.keys(next).length) await tx.update(s.entries).set(next).where(eq(s.entries.id, target.id));
      if (tagIds) await setTags(tx, [target.id], tagIds);
    }
    // dividir vale também para parcelas já pagas; só quem já teve reembolso recebido fica de fora
    if (shares) {
      // parcelamento: a compra toda; conta fixa: meses pagos não mudam
      for (const target of entry.groupId ? await seriesRows(tx, entry, scope) : targets) {
        const settled = await tx
          .select({ id: s.settlements.id })
          .from(s.settlements)
          .innerJoin(s.shares, eq(s.settlements.shareId, s.shares.id))
          .where(eq(s.shares.entryId, target.id));
        if (target.id === entry.id) await setShares(tx, [target.id], shares, cash);
        else if (!settled.length) await setShares(tx, [target.id], shares);
      }
    }
    if (entry.recurrenceId && scope !== 'one') {
      const { description, amountCents, accountId, categoryId } = common;
      const rule = { description, amountCents, accountId, categoryId };
      if (Object.values(rule).some((v) => v !== undefined)) {
        await tx.update(s.recurrences).set(rule).where(eq(s.recurrences.id, entry.recurrenceId));
      }
    }
    // nova data para a série: encerra a regra antiga e começa outra, para os próximos meses seguirem o novo dia
    if (rule && scope !== 'one' && dateChanged) {
      const ids = targets.map((t) => t.id);
      const moved = await tx.select().from(s.entries).where(inArray(s.entries.id, ids)).orderBy(s.entries.date);
      const rows = await tx.select().from(s.entries).where(eq(s.entries.recurrenceId, rule.id));
      const from = targets[0]!.occurrenceDate ?? targets[0]!.date;
      const kept = rows.filter((r) => !ids.includes(r.id) && r.occurrenceDate! >= from).map((r) => r.occurrenceDate!);
      const [current] = await tx.select().from(s.recurrences).where(eq(s.recurrences.id, rule.id));
      const [created] = await tx
        .insert(s.recurrences)
        .values({
          ...current!,
          id: undefined,
          startDate: moved[0]!.date,
          skippedDates: [...kept, ...rule.skippedDates.filter((d) => d >= from)].map(shift),
        })
        .returning();
      await tx.update(s.recurrences).set({ endDate: previousDay(from) }).where(eq(s.recurrences.id, rule.id));
      for (const row of moved) {
        await tx.update(s.entries).set({ recurrenceId: created!.id, occurrenceDate: row.date }).where(eq(s.entries.id, row.id));
      }
    }
  });
}

export async function removeOne(tx: Db, id: number, scope: Scope) {
  const [entry] = await tx.select().from(s.entries).where(eq(s.entries.id, id));
  if (!entry) return;
  const targets = await scoped(tx, entry, scope);
  if (entry.recurrenceId) {
    const [rule] = await tx.select().from(s.recurrences).where(eq(s.recurrences.id, entry.recurrenceId));
    if (rule) {
      const skippedDates = [...new Set([...rule.skippedDates, ...targets.map((t) => t.occurrenceDate!)])];
      const endDate = scope === 'one' ? rule.endDate : targets.length ? previousDay(targets[0]!.date) : rule.endDate;
      await tx.update(s.recurrences).set({ skippedDates, endDate }).where(eq(s.recurrences.id, rule.id));
    }
  }
  const ids = targets.map((t) => t.id);
  const paidBy = await tx
    .select({ incomeId: s.settlements.incomeEntryId })
    .from(s.settlements)
    .innerJoin(s.shares, eq(s.settlements.shareId, s.shares.id))
    .where(inArray(s.shares.entryId, ids));
  await tx.delete(s.entries).where(inArray(s.entries.id, ids));
  await releaseIncomes(tx, paidBy.flatMap((x) => (x.incomeId ? [x.incomeId] : [])));
}

export async function deleteEntry(db: Database, id: number, scope: Scope = 'one') {
  await db.transaction((tx) => removeOne(tx, id, scope));
}

/** Exclui os marcados, todos ou nenhum. O escopo vale para os que são parcela ou conta fixa. */
export async function deleteEntries(db: Database, ids: number[], scope: Scope = 'one') {
  await db.transaction(async (tx) => {
    for (const id of ids) await removeOne(tx, id, scope);
  });
}
const previousDay = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

type Edited = Required<Pick<Entry, 'description' | 'amountCents' | 'date' | 'accountId' | 'categoryId' | 'paid' | 'notes' | 'invoiceMonth'>> & {
  tagIds: number[];
  shares: { personId: number; amountCents: number }[];
  cash?: Cash[];
};

/** Só o que mudou no formulário, para não sobrescrever as outras parcelas ou meses. */
export async function changedFields(db: Db, id: number, edited: Edited, scope: Scope): Promise<EntryPatch> {
  const [before] = await db.select().from(s.entries).where(eq(s.entries.id, id));
  if (!before) throw new Error('Lançamento não encontrado');
  const current = await db.select().from(s.shares).where(eq(s.shares.entryId, id));
  const links = await db.select().from(s.entryTags).where(eq(s.entryTags.entryId, id));
  const isCard = (await accountOf(db, edited.accountId)).kind === 'card';
  const patch: EntryPatch = {};
  const fields = ['description', 'amountCents', 'date', 'accountId', 'categoryId', 'paid', 'notes', 'invoiceMonth'] as const;
  for (const field of fields) {
    if (field === 'invoiceMonth' && !edited.invoiceMonth) continue;
    // no cartão o formulário não mostra "pago"
    if (field === 'paid' && isCard) continue;
    if (edited[field] !== before[field]) Object.assign(patch, { [field]: edited[field] });
  }
  if (before.type === 'transfer') delete patch.categoryId;
  const sameTags = links.length === edited.tagIds.length && links.every((l) => edited.tagIds.includes(l.tagId));
  if (!sameTags) patch.tagIds = edited.tagIds;
  const sameShares =
    current.length === edited.shares.length &&
    edited.shares.every((x) => current.some((c) => c.personId === x.personId && c.amountCents === x.amountCents));
  // escolher "Todas" sem mudar mais nada é pedir para repetir esta divisão nas outras
  const spread = scope !== 'one' && edited.shares.length > 0 && !Object.keys(patch).length;
  const cashKey = (list: Cash[]) => {
    const sums = new Map<string, number>();
    for (const c of list) sums.set(`${c.personId}:${c.payerId}`, (sums.get(`${c.personId}:${c.payerId}`) ?? 0) + c.cents);
    return JSON.stringify([...sums].sort());
  };
  const sameCash = !edited.cash || cashKey(await cashOf(db, [id])) === cashKey(edited.cash);
  if (!sameShares || !sameCash || spread) {
    patch.shares = edited.shares;
    if (!sameCash) patch.cash = edited.cash;
  }
  return patch;
}

/** Mudou o fechamento ou o vencimento do cartão: reposiciona o que foi calculado pelas datas. */
export async function updateCardDays(db: Database, cardId: number, closingDay: number, dueDay: number) {
  await db.transaction(async (tx) => {
    const card = await accountOf(tx, cardId);
    if (card.kind !== 'card' || (card.closingDay === closingDay && card.dueDay === dueDay)) return;
    const rows = await tx
      .select()
      .from(s.entries)
      .where(or(eq(s.entries.accountId, cardId), eq(s.entries.toAccountId, cardId)));
    const computed = await Promise.all(rows.map((e) => invoiceMonthOfEntry(tx, e)));
    await tx.update(s.accounts).set({ closingDay, dueDay }).where(eq(s.accounts.id, cardId));
    for (const [i, e] of rows.entries()) {
      // o que veio da fatura do banco ou foi escolhido à mão é diferente do cálculo: fica
      if (e.invoiceMonth !== computed[i]) continue;
      await tx.update(s.entries).set({ invoiceMonth: await invoiceMonthOfEntry(tx, e) }).where(eq(s.entries.id, e.id));
    }
  });
}