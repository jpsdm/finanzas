/** Datas são strings 'YYYY-MM-DD' e meses 'YYYY-MM' (sem fuso). */
const pad = (n: number) => String(n).padStart(2, '0');

export const monthOf = (date: string) => date.slice(0, 7);

export function daysInMonth(month: string): number {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y!, m!, 0)).getUTCDate();
}

/** Dia do mês, limitado ao último dia (31 em fevereiro vira 28/29). */
export const dateInMonth = (month: string, day: number) =>
  `${month}-${pad(Math.min(day, daysInMonth(month)))}`;

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const total = y! * 12 + (m! - 1) + n;
  return `${Math.floor(total / 12)}-${pad((total % 12) + 1)}`;
}

export const addMonthsToDate = (date: string, n: number, day = Number(date.slice(8))) =>
  dateInMonth(addMonths(monthOf(date), n), day);

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export const diffDays = (a: string, b: string) =>
  Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);

const saoPaulo = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Meia-noite UTC exata é uma data sem hora: converter o fuso voltaria um dia. */
export const toSaoPauloDate = (iso: string) =>
  /T00:00:00(\.000)?Z$/.test(iso) ? iso.slice(0, 10) : saoPaulo.format(new Date(iso));
export const today = () => saoPaulo.format(new Date());

export const formatDate = (date: string) => date.split('-').reverse().join('/');

export function monthLabel(month: string): string {
  const label = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${month}-01T00:00:00Z`),
  );
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/** As 6 semanas, de domingo a sábado, que mostram o mês num calendário. */
export function calendarDays(month: string): string[] {
  const first = `${month}-01`;
  const start = addDays(first, -new Date(`${first}T00:00:00Z`).getUTCDay());
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

/** Máscara de digitação dd/mm/aaaa. "5/" vira "05/"; uma data ISO colada vira dd/mm/aaaa. */
export function maskDate(text: string): string {
  const iso = /^\s*(\d{4})-(\d{2})-(\d{2})\s*$/.exec(text);
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
  const parts: string[] = [];
  let digits = '';
  for (const char of text) {
    const size = parts.length < 2 ? 2 : 4;
    if (/\d/.test(char)) {
      if (digits.length === size) {
        if (parts.length === 2) break;
        parts.push(digits);
        digits = '';
      }
      digits += char;
    } else if (char === '/' && digits && parts.length < 2) {
      parts.push(digits.padStart(2, '0'));
      digits = '';
    }
  }
  return [...parts, digits].join('/');
}

/** dd/mm/aaaa (ou dd/mm/aa) para ISO; null se incompleta ou se o dia não existe. */
export function parseDate(text: string): string | null {
  const match = /^(\d{2})\/(\d{2})\/(\d{2}|\d{4})$/.exec(text);
  if (!match) return null;
  const [, day, month, typed] = match;
  const year = typed!.length === 2 ? `20${typed}` : typed!;
  if (+year < 1900 || +month! < 1 || +month! > 12 || +day! < 1 || +day! > daysInMonth(`${year}-${month}`)) return null;
  return `${year}-${month}-${day}`;
}
