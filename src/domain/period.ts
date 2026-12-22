import { addDays, addMonths, dateInMonth, diffDays, monthLabel, monthOf } from './dates';

export type PeriodKind = 'mes' | 'hoje' | 'semana' | '15d' | 'fds' | 'intervalo';
export type Period = { kind: PeriodKind; start: string; end: string; month: string };

export const PERIOD_OPTIONS: [PeriodKind, string][] = [
  ['hoje', 'Hoje'],
  ['semana', 'Esta semana'],
  ['fds', 'Final de semana'],
  ['15d', 'Últimos 15 dias'],
  ['mes', 'Este mês'],
];

const isDate = (v?: string): v is string => /^\d{4}-\d{2}-\d{2}$/.test(v ?? '');
const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

function preset(kind: PeriodKind, today: string): [string, string] {
  if (kind === 'semana') {
    const start = addDays(today, -weekday(today));
    return [start, addDays(start, 6)];
  }
  if (kind === '15d') return [addDays(today, -14), today];
  if (kind === 'fds') {
    // o fim de semana atual ou, em dia útil, o que passou
    const saturday = addDays(today, -((weekday(today) + 1) % 7));
    return [saturday, addDays(saturday, 1)];
  }
  return [today, today];
}

export function parsePeriod(params: Record<string, string | undefined>, today: string): Period {
  const kind = (params.periodo ?? 'mes') as PeriodKind;
  const known = PERIOD_OPTIONS.some(([k]) => k === kind) || kind === 'intervalo';
  if (known && kind !== 'mes') {
    const { de, ate } = params;
    if (isDate(de) && isDate(ate)) {
      const [start, end] = de <= ate ? [de, ate] : [ate, de];
      return { kind, start, end, month: monthOf(end) };
    }
    if (kind !== 'intervalo') {
      const [start, end] = preset(kind, today);
      return { kind, start, end, month: monthOf(end) };
    }
  }
  const month = /^\d{4}-\d{2}$/.test(params.mes ?? '') ? params.mes! : monthOf(today);
  return { kind: 'mes', start: `${month}-01`, end: dateInMonth(month, 31), month };
}

/** Parâmetros de URL do período anterior (-1) ou seguinte (1). */
export function shiftPeriod(p: Period, direction: 1 | -1): Record<string, string> {
  if (p.kind === 'mes') return { mes: addMonths(p.month, direction) };
  const step = p.kind === 'fds' || p.kind === 'semana' ? 7 : diffDays(p.end, p.start) + 1;
  return { periodo: p.kind, de: addDays(p.start, step * direction), ate: addDays(p.end, step * direction) };
}

export const shortDate = (date: string) =>
  new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short', timeZone: 'UTC' })
    .format(new Date(`${date}T00:00:00Z`))
    .replace(' de ', ' ')
    .replace('.', '');

export function periodLabel(p: Period): string {
  if (p.kind === 'mes') return monthLabel(p.month).replace(' de ', ' ');
  return p.start === p.end ? shortDate(p.start) : `${shortDate(p.start)} à ${shortDate(p.end)}`;
}
