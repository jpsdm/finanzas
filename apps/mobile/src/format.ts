import { addDays, monthLabel, monthOf, today } from '@finanzas/core/domain/dates';

export const capital = (text: string) => text.replace(/^./, (c) => c.toUpperCase());

/** "Novembro", ou "Jan. 27" quando o ano muda. */
export function shortMonth(month: string, base: string) {
  const name = capital(monthLabel(month).split(' ')[0]!);
  return month.slice(0, 4) === base.slice(0, 4) ? name : `${name.slice(0, 3)}. ${month.slice(2, 4)}`;
}

export const monthName = (month: string) => monthLabel(month).split(' ')[0]!.toLowerCase();

/** "Hoje", "Ontem", "30 de dezembro". */
export function dayLabel(date: string) {
  if (date === today()) return 'Hoje';
  if (date === addDays(today(), -1)) return 'Ontem';
  const label = `${Number(date.slice(8))} de ${monthName(monthOf(date))}`;
  return date.slice(0, 4) === today().slice(0, 4) ? label : `${label} de ${date.slice(0, 4)}`;
}
