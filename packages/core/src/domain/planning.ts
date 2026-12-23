import { addDays, addMonths, addMonthsToDate, dateInMonth, diffDays, monthOf } from './dates';

/**
 * Planejamento por salário: cada um abre um ciclo que vai até a véspera do próximo,
 * e tudo que vence dentro dele é pago com aquele dinheiro.
 */

/** `id` é o do lançamento do salário. */
export type Salary = { id: number; date: string; paid: boolean; cents: number; label: string };

export type PlanItem = {
  key: string;
  /** só lançamentos podem ser passados para outro salário */
  entryId?: number;
  label: string;
  date: string;
  /** positivo entra, negativo sai */
  cents: number;
  kind: 'bill' | 'invoice' | 'income' | 'salary';
  note?: string;
  salaryEntryId?: number | null;
};

export type Line = PlanItem & { effective: string; overdue: boolean; moved: boolean; balanceCents: number };

export type Cycle = {
  start: string;
  end: string;
  salary: Salary | null;
  lines: Line[];
  incomeCents: number;
  /** positivo */
  expenseCents: number;
  /** ciclo atual: saldo de hoje + entradas - contas; os outros: só entradas - contas */
  leftoverCents: number;
  /** o que deve haver na conta no fim do ciclo */
  accumulatedCents: number;
  /** data da última conta do ciclo */
  lastDue: string | null;
  /** primeiro dia em que a conta ficaria negativa */
  shortOn: string | null;
};

export function planCycles(
  balanceCents: number,
  salaries: Salary[],
  items: PlanItem[],
  today: string,
  count = 4,
): Cycle[] {
  const sorted = [...salaries].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  // o ciclo atual começa no último salário que já devia ter caído; sem nenhum, hoje
  const current = sorted.filter((x) => x.date <= today).at(-1) ?? null;
  const later = sorted.filter((x) => x.date > today && x.date !== current?.date);
  const chain: { start: string; salary: Salary | null }[] = [
    { start: current?.date ?? today, salary: current },
    ...later.filter((x, i) => x.date !== later[i - 1]?.date).map((salary) => ({ start: salary.date, salary })),
  ];
  const shown = chain.slice(0, count);
  const monthAfter = (date: string) => addDays(addMonthsToDate(date, 1), -1);
  const ends = shown.map((c, i) => {
    if (chain[i + 1]) return addDays(chain[i + 1]!.start, -1);
    const end = monthAfter(c.start);
    // série de salário encerrada: o ciclo não pode acabar antes de hoje e esconder as contas
    return end < today ? monthAfter(today) : end;
  });

  const lines: PlanItem[] = [
    ...items,
    ...shown.flatMap(({ salary }) =>
      salary && !salary.paid
        ? [{ key: `s${salary.id}`, label: salary.label, date: salary.date, cents: salary.cents, kind: 'salary' as const }]
        : [],
    ),
  ];

  const buckets: Omit<Line, 'balanceCents'>[][] = shown.map(() => []);
  for (const item of lines) {
    // entrada prevista de um ciclo que já passou não é dinheiro com que contar
    if (item.cents > 0 && item.date < shown[0]!.start) continue;
    const overdue = item.kind !== 'salary' && item.cents < 0 && item.date < today;
    let effective = item.date < today ? today : item.date;
    const chosen = item.salaryEntryId ? shown.findIndex((c) => c.salary?.id === item.salaryEntryId) : -1;
    let index = chosen;
    if (index < 0) {
      if (effective > ends.at(-1)!) continue;
      index = Math.max(0, shown.findLastIndex((c) => c.start <= effective));
    } else {
      // passada para outro salário: a data fica dentro do ciclo escolhido
      const first = shown[index]!.start > today ? shown[index]!.start : today;
      if (effective < first) effective = first;
      else if (effective > ends[index]!) effective = ends[index]! > today ? ends[index]! : today;
    }
    buckets[index]!.push({ ...item, effective, overdue, moved: chosen >= 0 });
  }

  let running = balanceCents;
  return shown.map((cycle, i) => {
    const opening = running;
    let shortOn: string | null = i === 0 && opening < 0 ? today : null;
    const done = buckets[i]!
      // no mesmo dia, o dinheiro entra antes de sair
      .sort((a, b) => a.effective.localeCompare(b.effective) || b.cents - a.cents)
      .map((line) => {
        running += line.cents;
        if (running < 0) shortOn ??= line.effective;
        return { ...line, balanceCents: running };
      });
    const incomeCents = done.reduce((sum, l) => sum + Math.max(0, l.cents), 0);
    const expenseCents = done.reduce((sum, l) => sum - Math.min(0, l.cents), 0);
    return {
      start: cycle.start,
      end: ends[i]!,
      salary: cycle.salary,
      lines: done,
      incomeCents,
      expenseCents,
      leftoverCents: (i === 0 ? balanceCents : 0) + incomeCents - expenseCents,
      accumulatedCents: running,
      lastDue: done.filter((l) => l.cents < 0).at(-1)?.effective ?? null,
      shortOn,
    };
  });
}

/**
 * Quanto ainda falta gastar, até os limites, dentro de um ciclo: o que resta de cada mês,
 * na proporção dos dias daquele mês que caem no ciclo (no mês atual, contando de hoje).
 */
export function reserveFor(cycle: { start: string; end: string }, remainingByMonth: Map<string, number>, today: string) {
  let total = 0;
  const from = cycle.start > today ? cycle.start : today;
  for (let month = monthOf(from); month <= monthOf(cycle.end); month = addMonths(month, 1)) {
    const first = month === monthOf(today) ? today : `${month}-01`;
    const last = dateInMonth(month, 31);
    const a = from > first ? from : first;
    const b = cycle.end < last ? cycle.end : last;
    if (a > b) continue;
    total += Math.round(((remainingByMonth.get(month) ?? 0) * (diffDays(b, a) + 1)) / (diffDays(last, first) + 1));
  }
  return total;
}
