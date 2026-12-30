import { eq, inArray, isNotNull } from 'drizzle-orm';
import type { Database, Db } from '@finanzas/core/db/types';
import * as s from '@finanzas/core/db/schema';
import { invoiceMonthOfEntry, releaseIncomes } from './entries';

/** Todas as dívidas, com o que já foi pago e o que falta. */
export async function listShares(db: Db) {
  const rows = await db
    .select({ share: s.shares, entry: s.entries, person: s.people })
    .from(s.shares)
    .innerJoin(s.entries, eq(s.shares.entryId, s.entries.id))
    .innerJoin(s.people, eq(s.shares.personId, s.people.id))
    .orderBy(s.entries.date);
  const names = new Map((await db.select().from(s.people)).map((p) => [p.id, p.name]));
  const paid = new Map<number, number>();
  const covered = new Map<number, Map<string, number>>();
  for (const x of await db.select().from(s.settlements)) {
    paid.set(x.shareId, (paid.get(x.shareId) ?? 0) + x.amountCents);
    const payer = x.payerId ? names.get(x.payerId) : undefined;
    if (!payer) continue;
    const by = covered.get(x.shareId) ?? new Map<string, number>();
    covered.set(x.shareId, by.set(payer, (by.get(payer) ?? 0) + x.amountCents));
  }
  return rows.map(({ share, entry, person }) => {
    const paidCents = paid.get(share.id) ?? 0;
    const coveredBy = [...(covered.get(share.id) ?? [])].map(([name, cents]) => ({ name, cents }));
    return { ...share, entry, person, paidCents, coveredBy, openCents: share.amountCents - share.forgivenCents - paidCents };
  });
}

/** Quem ainda deve na mesma compra e pode ter sido inteirado por quem está pagando. */
export function coverOptions<T extends { personId: number; entryId: number; openCents: number; person: { name: string } }>(
  shares: T[],
  paying: { personId: number; entryId: number }[],
) {
  const payers = new Set(paying.map((x) => x.personId));
  if (payers.size !== 1) return [];
  const entries = new Set(paying.map((x) => x.entryId));
  const found = new Map<number, { personId: number; name: string; openCents: number }>();
  for (const x of shares) {
    if (x.openCents <= 0 || !entries.has(x.entryId) || payers.has(x.personId)) continue;
    const sum = (found.get(x.personId)?.openCents ?? 0) + x.openCents;
    found.set(x.personId, { personId: x.personId, name: x.person.name, openCents: sum });
  }
  return [...found.values()];
}

/** Entradas (PIX) que ainda têm saldo para quitar dívidas. */
export async function incomeAvailable(db: Db) {
  const incomes = await db.select().from(s.entries).where(eq(s.entries.type, 'income'));
  const used = new Map<number, number>();
  for (const x of await db.select().from(s.settlements).where(isNotNull(s.settlements.incomeEntryId))) {
    used.set(x.incomeEntryId!, (used.get(x.incomeEntryId!) ?? 0) + x.amountCents);
  }
  return incomes
    .map((e) => ({ ...e, availableCents: e.amountCents - (used.get(e.id) ?? 0) }))
    .filter((e) => e.availableCents > 0 && !e.pixEntryId)
    .sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * Quita dívidas (da mais antiga para a mais nova) com uma entrada já lançada,
 * ou cria a entrada em `accountId`. Sem nenhum dos dois: dinheiro em mãos.
 */
export async function settle(
  db: Database,
  opts: {
    shareIds: number[];
    amountCents?: number;
    incomeEntryId?: number | null;
    accountId?: number | null;
    date: string;
    /** o que não for pago agora deixa de ser cobrado e vira despesa sua */
    forgiveRest?: boolean;
    /** o que passar do devido foi para inteirar a parte desta pessoa, na mesma compra */
    coverPersonId?: number | null;
  },
) {
  await db.transaction(async (tx) => {
    const all = await listShares(tx);
    const open = all.filter((x) => opts.shareIds.includes(x.id) && x.openCents > 0);
    if (!open.length) throw new Error('Selecione ao menos uma dívida em aberto');
    const owed = open.reduce((sum, x) => sum + x.openCents, 0);
    const payer = open[0]!.personId;
    let covered: typeof open = [];
    if (opts.coverPersonId) {
      if (!coverOptions(all, open).some((c) => c.personId === opts.coverPersonId)) {
        throw new Error('Essa pessoa não deve nada nesta compra');
      }
      covered = all.filter((x) => x.personId === opts.coverPersonId && x.openCents > 0 && open.some((o) => o.entryId === x.entryId));
    }
    const limit = owed + covered.reduce((sum, x) => sum + x.openCents, 0);
    // com cobertura o valor precisa ser o que entrou de fato: supor quitaria tudo sem o dinheiro existir
    if (opts.coverPersonId && !opts.incomeEntryId && !opts.amountCents) throw new Error('Informe o total recebido');
    let amount = Math.min(opts.amountCents ?? (opts.coverPersonId ? limit : owed), limit);
    let incomeEntryId = opts.incomeEntryId ?? null;
    if (incomeEntryId) {
      const income = (await incomeAvailable(tx)).find((e) => e.id === incomeEntryId);
      if (!income) throw new Error('Essa entrada não tem saldo disponível');
      amount = Math.min(amount, income.availableCents);
    }
    if (amount <= 0) throw new Error('Valor inválido');
    if (opts.coverPersonId && amount <= owed) throw new Error('Para inteirar alguém, o total recebido precisa passar do que essa pessoa deve');
    if (!incomeEntryId && opts.accountId) {
      const entry = {
        type: 'income' as const,
        description: `Reembolso de ${[...new Set(open.map((x) => x.person.name))].join(', ')}`,
        amountCents: amount,
        date: opts.date,
        accountId: opts.accountId,
        paid: true,
      };
      const [row] = await tx
        .insert(s.entries)
        .values({ ...entry, invoiceMonth: await invoiceMonthOfEntry(tx, entry) })
        .returning({ id: s.entries.id });
      incomeEntryId = row!.id;
    }
    for (const share of open) {
      const part = Math.min(amount, share.openCents);
      if (part > 0) await tx.insert(s.settlements).values({ shareId: share.id, amountCents: part, date: opts.date, incomeEntryId });
      amount -= part;
      if (opts.forgiveRest && part < share.openCents) await addForgiven(tx, share, share.openCents - part);
    }
    for (const share of covered) {
      const part = Math.min(amount, share.openCents);
      if (part <= 0) break;
      await tx.insert(s.settlements).values({ shareId: share.id, amountCents: part, date: opts.date, incomeEntryId, payerId: payer });
      amount -= part;
    }
    if (incomeEntryId) await markReimbursement(tx, incomeEntryId);
  });
}

/** A entrada que quitou dívidas vira "Reembolso". Se sobrar valor, a categoria que você escolheu fica. */
async function markReimbursement(db: Db, incomeEntryId: number) {
  const [category] = await db.select().from(s.categories).where(eq(s.categories.system, 'reimbursement'));
  const [income] = await db.select().from(s.entries).where(eq(s.entries.id, incomeEntryId));
  if (!category || !income) return;
  const left = (await incomeAvailable(db)).some((e) => e.id === incomeEntryId);
  if (left && income.categorySource === 'user') return;
  await db.update(s.entries).set({ categoryId: category.id, categorySource: 'system' }).where(eq(s.entries.id, incomeEntryId));
}

/** Entradas que podem ser o pagamento de uma dívida, as mais prováveis primeiro. */
export function rankReimbursement(
  share: { openCents: number; person: { name: string }; entry: { date: string } },
  income: { availableCents: number; description: string; date: string },
): number {
  const words = (v: string) => v.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const described = new Set(words(income.description));
  // palavra inteira: "Ana" não é "Mariana"; nome e sobrenome valem mais que só o nome
  const [first = '', ...rest] = words(share.person.name);
  const named = described.has(first) ? 40 + 5 * rest.filter((w) => described.has(w)).length : 0;
  return (income.availableCents === share.openCents ? 50 : 0) + named + (income.date >= share.entry.date ? 5 : 0);
}

const addForgiven = (db: Db, share: { id: number; forgivenCents: number }, cents: number) =>
  db.update(s.shares).set({ forgivenCents: share.forgivenCents + cents }).where(eq(s.shares.id, share.id));

/** Desiste de cobrar tudo o que falta, ou só `amountCents`: o perdoado volta a ser despesa sua. */
export async function forgive(db: Database, shareId: number, amountCents?: number) {
  const share = (await listShares(db)).find((x) => x.id === shareId);
  if (!share || share.openCents <= 0) return;
  const cents = Math.min(amountCents ?? share.openCents, share.openCents);
  if (cents > 0) await addForgiven(db, share, cents);
}

/** Vai cobrar só `keepCents` do que falta; o resto é por sua conta. Zero perdoa tudo. */
export async function chargeOnly(db: Database, shareId: number, keepCents: number) {
  const share = (await listShares(db)).find((x) => x.id === shareId);
  if (!share || share.openCents <= 0) return;
  if (keepCents >= share.openCents) throw new Error('Informe um valor menor que o que falta receber');
  await forgive(db, shareId, share.openCents - Math.max(keepCents, 0));
}

export async function undoSettlements(db: Database, shareId: number) {
  const removed = await db.delete(s.settlements).where(eq(s.settlements.shareId, shareId)).returning();
  // desfaz junto o que essa pessoa usou para inteirar outras com o mesmo dinheiro
  const [share] = await db.select().from(s.shares).where(eq(s.shares.id, shareId));
  if (share) {
    const others = await db.select().from(s.shares).where(eq(s.shares.entryId, share.entryId));
    const covers = await db.select().from(s.settlements).where(eq(s.settlements.payerId, share.personId));
    const gone = covers.filter(
      (c) => others.some((o) => o.id === c.shareId) && removed.some((r) => r.incomeEntryId === c.incomeEntryId),
    );
    if (gone.length) await db.delete(s.settlements).where(inArray(s.settlements.id, gone.map((c) => c.id)));
  }
  // reabrir é voltar a cobrar tudo
  await db.update(s.shares).set({ forgivenCents: 0 }).where(eq(s.shares.id, shareId));
  await releaseIncomes(db, removed.flatMap((x) => (x.incomeEntryId ? [x.incomeEntryId] : [])));
}

/** Cada recebimento é sugerido para uma dívida só, a de maior pontuação. Devolve dívida -> entrada. */
export function assignSuggestions(options: { key: string; incomeId: number; score: number }[]) {
  const taken = new Set<number>();
  const chosenKeys = new Map<string, number>();
  // só sugere quando o valor ou o nome batem
  for (const o of options.filter((o) => o.score >= 45).sort((a, b) => b.score - a.score)) {
    if (chosenKeys.has(o.key) || taken.has(o.incomeId)) continue;
    chosenKeys.set(o.key, o.incomeId);
    taken.add(o.incomeId);
  }
  return chosenKeys;
}
