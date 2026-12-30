import { addDays, addMonths, addMonthsToDate, dateInMonth, diffDays, monthOf } from './dates';
import { splitCents } from './money';

/**
 * Mês (do vencimento) da fatura de uma compra. Compras no dia do fechamento
 * já entram na fatura seguinte.
 */
export function invoiceMonthFor(date: string, closingDay: number, dueDay: number): string {
  let closingMonth = monthOf(date);
  if (date >= dateInMonth(closingMonth, closingDay)) closingMonth = addMonths(closingMonth, 1);
  return dueDay > closingDay ? closingMonth : addMonths(closingMonth, 1);
}

export function buildInstallments(total: number, count: number, firstDate: string) {
  return splitCents(total, count).map((amountCents, i) => ({
    number: i + 1,
    total: count,
    amountCents,
    date: addMonthsToDate(firstDate, i),
  }));
}

export type Frequency = 'weekly' | 'monthly' | 'yearly';

export function occurrenceDates(
  rule: { frequency: Frequency; startDate: string; endDate?: string | null },
  until: string,
): string[] {
  const last = rule.endDate && rule.endDate < until ? rule.endDate : until;
  const dates: string[] = [];
  for (let i = 0; ; i++) {
    const date =
      rule.frequency === 'weekly'
        ? addDays(rule.startDate, i * 7)
        : addMonthsToDate(rule.startDate, i * (rule.frequency === 'yearly' ? 12 : 1));
    if (date > last) return dates;
    dates.push(date);
  }
}

export type MatchSide = {
  id: number;
  type: string;
  amountCents: number;
  date: string;
  accountId: number;
  paid?: boolean;
  installmentNumber?: number | null;
  installmentTotal?: number | null;
};

/** Uma transferência lançada à mão aparece no banco como saída da conta de origem. */
export const compatibleTypes = (planned: string, imported: string) =>
  planned === imported || (planned === 'transfer' && imported === 'expense');

/** Pontua quão provável é que o importado seja o pagamento do previsto; null = incompatível. */
export function matchScore(planned: MatchSide, imported: MatchSide): number | null {
  if (!compatibleTypes(planned.type, imported.type) || planned.accountId !== imported.accountId) return null;
  const days = Math.abs(diffDays(planned.date, imported.date));
  if (days > 10) return null;
  const diff = Math.abs(planned.amountCents - imported.amountCents);
  // valor diferente só faz sentido em conta variável ainda não paga
  if (diff && (planned.paid || diff > planned.amountCents * 0.1)) return null;
  if (planned.installmentTotal && imported.installmentTotal) {
    if (
      planned.installmentTotal !== imported.installmentTotal ||
      planned.installmentNumber !== imported.installmentNumber
    ) {
      return null;
    }
  }
  return 100 - days * 3 - (diff === 0 ? 0 : 30) + (imported.installmentTotal ? 10 : 0);
}

/** Parte de cada pessoa em cada parcela (`rooms` = valor das parcelas), sem perder centavos nem estourar nenhuma. */
export function allocateShares(totals: number[], rooms: number[]): number[][] {
  const left = [...rooms];
  return totals.map((total) => {
    // centavos de arredondamento de várias pessoas passam para a parcela seguinte
    let overflow = 0;
    return splitCents(total, rooms.length).map((part, i) => {
      const wanted = part + overflow;
      const amount = Math.min(wanted, left[i]!);
      overflow = wanted - amount;
      left[i] = left[i]! - amount;
      return amount;
    });
  });
}

export type SplitInput = {
  /** parte digitada; 0 = divisão igual */
  amountCents: number;
  /** quanto a pessoa entregou em dinheiro */
  cashCents?: number;
  /** posição de quem ela inteirou com o que passou; sem isso, a sobra é redividida entre todos */
  cover?: number;
  /** já recebido por fora do dinheiro (Pix vinculado) */
  paidCents?: number;
};

/** Dinheiro que quita a parte de `on`, entregue por `by` (posições na lista). */
export type CashPart = { on: number; by: number; cents: number };

/**
 * Divide a compra entre você e as pessoas. Quem paga em dinheiro mais que a própria parte
 * passa a ter essa parte (e os outros pagam menos), a não ser que tenha inteirado alguém.
 */
export function planSplit(totalCents: number, people: SplitInput[]): { amounts: number[]; mine: number; cash: CashPart[]; error?: string } {
  const covers = (i: number) => {
    const to = people[i]!.cover;
    return to !== undefined && to !== i && Boolean(people[to]);
  };
  const fixed = people.map((p) => p.amountCents || null);
  let equal = 0;
  for (let changed = true; changed; ) {
    const open = fixed.filter((v) => v === null).length;
    const used = fixed.reduce<number>((sum, v) => sum + (v ?? 0), 0);
    equal = Math.max(0, Math.floor((totalCents - used) / (open + 1)));
    changed = false;
    people.forEach((p, i) => {
      const given = (p.cashCents ?? 0) + (p.paidCents ?? 0);
      // parte automática nunca fica abaixo do que já foi recebido
      if (!covers(i) && (p.cashCents || !p.amountCents) && given > (fixed[i] ?? equal)) {
        fixed[i] = given;
        changed = true;
      }
    });
  }
  const amounts = fixed.map((v) => v ?? equal);
  const mine = totalCents - amounts.reduce((sum, v) => sum + v, 0);
  const left = amounts.map((v, i) => v - (people[i]!.paidCents ?? 0));
  const cash: CashPart[] = [];
  const pay = (on: number, by: number, cents: number) => {
    const part = Math.max(0, Math.min(cents, left[on]!));
    if (part) cash.push({ on, by, cents: part });
    left[on] = left[on]! - part;
    return cents - part;
  };
  // primeiro cada um quita a própria parte; só o que passar vai para quem foi inteirado
  const surplus = people.map((p, i) => pay(i, i, p.cashCents ?? 0));
  let over = false;
  surplus.forEach((cents, i) => {
    if (cents > 0 && (!covers(i) || pay(people[i]!.cover!, i, cents) > 0)) over = true;
  });
  const error =
    mine < 0 ? 'As partes passam do valor da compra' : over ? 'O dinheiro informado passa do que falta nessa compra' : undefined;
  return { amounts, mine, cash, error };
}

/** A divisão gravada é a automática? Então o formulário abre sem valores fixos e reajusta sozinho. */
export const isAutoSplit = (totalCents: number, stored: SplitInput[]) =>
  planSplit(totalCents, stored.map((p) => ({ ...p, amountCents: 0 }))).amounts.every((v, i) => v === stored[i]!.amountCents);

/** A divisão gravada, do jeito que o formulário precisa para editar: parte, dinheiro e quem foi inteirado. */
export function splitDraft(
  totalCents: number,
  shares: { id: number; personId: number; amountCents: number; forgivenCents: number }[],
  settlements: { shareId: number; amountCents: number; incomeEntryId: number | null; payerId: number | null }[],
  /** série: o formulário não manda o dinheiro, então os valores gravados têm que voltar como estão */
  series = false,
) {
  const rows = shares.map((share) => {
    let cashCents = 0;
    let paidCents = 0;
    let coverId: number | undefined;
    for (const x of settlements) {
      const on = shares.find((o) => o.id === x.shareId);
      if (!on) continue;
      if (x.incomeEntryId) {
        if (on.personId === share.personId) paidCents += x.amountCents;
      } else if ((x.payerId ?? on.personId) === share.personId) {
        cashCents += x.amountCents;
        if (on.personId !== share.personId) coverId = on.personId;
      }
    }
    return { personId: share.personId, amountCents: share.amountCents, forgivenCents: share.forgivenCents, cashCents, paidCents, coverId };
  });
  const auto = !series && isAutoSplit(
    totalCents,
    rows.map((r) => ({ ...r, cover: r.coverId === undefined ? undefined : rows.findIndex((o) => o.personId === r.coverId) })),
  );
  // divisão automática abre sem valores fixos, para reajustar quando o dinheiro mudar
  return rows.map((r) => ({ ...r, amountCents: auto ? 0 : r.amountCents }));
}

/** Texto com que o banco registra, no extrato do cartão, o pagamento de uma fatura. */
export const isCardPayment = (description: string) =>
  /(pagamento|pagto|pgto)\.?\s+((de|da)\s+)?(fatura|cart[aã]o|antecipado|recebido|efetuado|on[ -]?line)|d[eé]bito\s+autom[aá]tico|obrigado pelo pagamento/i.test(
    description,
  );

export const closingDateOf = (month: string, closingDay: number, dueDay: number) =>
  dateInMonth(dueDay > closingDay ? month : addMonths(month, -1), closingDay);
