/** A lista de lançamentos e a de conciliação, iguais na web e no celular. */
import type { Db } from '../db/types';
import type { Period } from '../domain/period';
import { compatibleTypes } from '../domain/rules';
import { pendingReconciliation } from './reconciliation';
import type { Ledger } from './reports';
import { assignSuggestions, coverOptions, incomeAvailable, listShares, rankReimbursement } from './sharing';

export type Filters = {
  conta?: string;
  /** `expense`, `income`, `transfer`, com `-unpaid` para os em aberto */
  tipo?: string;
  categoria?: string;
  tag?: string;
  q?: string;
};

export function filterEntries(ledger: Ledger, period: Pick<Period, 'start' | 'end'>, filters: Filters) {
  const q = (filters.q ?? '').toLowerCase();
  return (
    ledger.entries
      // aparecem dentro da compra do cartão, ou soltas no extrato da conta filtrada
      .filter((e) => !e.pixEntryId || e.accountId === Number(filters.conta))
      .filter((e) => e.date >= period.start && e.date <= period.end)
      .filter((e) => !filters.conta || e.accountId === Number(filters.conta) || e.toAccountId === Number(filters.conta))
      .filter((e) => {
        if (!filters.tipo) return true;
        const [type, unpaid] = filters.tipo.split('-');
        return e.type === type && (!unpaid || !e.paid);
      })
      .filter((e) => !filters.categoria || e.categoryId === Number(filters.categoria))
      .filter((e) => !filters.tag || ledger.entryTags.some((t) => t.entryId === e.id && t.tagId === Number(filters.tag)))
      .filter((e) => !q || e.description.toLowerCase().includes(q))
      .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
  );
}

export type Candidate = { id: number; description: string; date: string; cents: number; accountId: number };
export type Waiting = {
  key: string;
  /** previsto ou manual, ou dívida de alguém */
  kind: 'entry' | 'share';
  id: number;
  title: string;
  date: string;
  cents: number;
  accountId: number | null;
  categoryId: number | null;
  /** id da transação do banco ou do recebimento mais provável */
  suggestion?: number;
  /** em que lista de `pools` procurar */
  pool: string;
  /** dívidas: só o que pesa na ordem (valor ou nome) */
  scores?: Record<number, number>;
  /** dívidas: quem mais deve na mesma compra */
  covers?: { personId: number; name: string; openCents: number }[];
};

/** O que espera conciliação até `end`, e de onde escolher o par de cada um. */
export async function reconcileItems(db: Db, ledger: Ledger, end: string) {
  const { manual, imported, suggestions } = await pendingReconciliation(db);
  const owed = (await listShares(db)).filter((x) => x.openCents > 0 && x.entry.date <= end);
  const incomes = (await incomeAvailable(db)).filter((e) => e.paid && ledger.accountById.get(e.accountId)?.kind === 'account');
  const pools: Record<string, Candidate[]> = {
    incomes: incomes.map((i) => ({ id: i.id, description: i.description, date: i.date, cents: i.availableCents, accountId: i.accountId })),
  };
  const bankPool = (accountId: number, type: string) => {
    const key = `${accountId}:${type}`;
    pools[key] ??= imported
      .filter((i) => i.entry.accountId === accountId && compatibleTypes(type, i.entry.type))
      .map((i) => ({ id: i.tx.id, description: i.entry.description, date: i.entry.date, cents: i.entry.amountCents, accountId }));
    return key;
  };
  const ranked = owed.map((x) => ({ x, scores: incomes.map((i) => ({ key: `s${x.id}`, incomeId: i.id, score: rankReimbursement(x, i) })) }));
  // cada recebimento é sugerido para uma dívida só, a que mais combina
  const assigned = assignSuggestions(ranked.flatMap((r) => r.scores));
  const items: Waiting[] = [
    ...manual
      .filter((e) => e.date <= end)
      .map((e) => ({
        key: `e${e.id}`,
        kind: 'entry' as const,
        id: e.id,
        title: e.description,
        date: e.date,
        cents: e.amountCents,
        accountId: e.accountId,
        categoryId: e.categoryId,
        suggestion: suggestions.get(e.id),
        pool: bankPool(e.accountId, e.type),
      })),
    ...ranked.map(({ x, scores }) => ({
      covers: coverOptions(owed, [x]),
      key: `s${x.id}`,
      kind: 'share' as const,
      id: x.id,
      title: `${x.person.name} · ${x.entry.description}${x.entry.installmentTotal ? ` (${x.entry.installmentNumber}/${x.entry.installmentTotal})` : ''}`,
      date: x.entry.date,
      cents: x.openCents,
      accountId: null,
      categoryId: null,
      suggestion: assigned.get(`s${x.id}`),
      pool: 'incomes',
      scores: Object.fromEntries(scores.filter((o) => o.score >= 40).map((o) => [o.incomeId, o.score])),
    })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  return { items, pools, owed };
}
