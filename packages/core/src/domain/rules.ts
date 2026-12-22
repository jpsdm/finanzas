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

/** Texto com que o banco registra, no extrato do cartão, o pagamento de uma fatura. */
export const isCardPayment = (description: string) =>
  /(pagamento|pagto|pgto)\.?\s+((de|da)\s+)?(fatura|cart[aã]o|antecipado|recebido|efetuado|on[ -]?line)|d[eé]bito\s+autom[aá]tico|obrigado pelo pagamento/i.test(
    description,
  );

export const closingDateOf = (month: string, closingDay: number, dueDay: number) =>
  dateInMonth(dueDay > closingDay ? month : addMonths(month, -1), closingDay);
