/** Todos os valores são inteiros em centavos. */
export function splitCents(total: number, parts: number): number[] {
  if (!Number.isInteger(total) || !Number.isInteger(parts) || parts < 1) {
    throw new Error('Divisão inválida');
  }
  const base = Math.trunc(total / parts);
  const rest = total - base * parts;
  // os centavos que sobram vão para as primeiras partes
  return Array.from({ length: parts }, (_, i) => base + (i < Math.abs(rest) ? Math.sign(rest) : 0));
}

export function parseBRL(input: string): number {
  const clean = input.replace(/[^\d,.-]/g, '');
  const normalized = clean.includes(',') ? clean.replace(/\./g, '').replace(',', '.') : clean;
  const value = Number(normalized);
  if (!clean || !Number.isFinite(value)) throw new Error(`Valor inválido: "${input}"`);
  return Math.round(value * 100);
}

const plain = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** 123456 -> "1.234,56" */
export const formatAmount = (cents: number) => plain.format(cents / 100);

/** O que está sendo digitado: os números entram pelos centavos ("1" -> "0,01", "1234" -> "12,34"). */
export function maskAmount(raw: string, deleting = false): string {
  const digits = raw.replace(/\D/g, '').slice(0, 13);
  const sign = raw.includes('-') ? '-' : '';
  const cents = Number(digits);
  // apagando até zerar, o campo fica vazio; só o "-" espera os números
  if (!digits || (!cents && deleting)) return sign;
  return sign + formatAmount(cents);
}

/** Valor copiado de outro lugar: "R$ 1.234,56", "1234.56" ou "1500" (mil e quinhentos). */
export function parsePasted(text: string): number | null {
  const clean = text.replace(/[^\d,.-]/g, '').replace(/[.,]+$/, '');
  if (!/\d/.test(clean)) return null;
  // o último ponto ou vírgula com até duas casas depois é o decimal; os outros são milhar
  const decimal = /[.,](\d{1,2})$/.exec(clean);
  const whole = (decimal ? clean.slice(0, decimal.index) : clean).replace(/\D/g, '');
  const cents = Number(whole || 0) * 100 + Number((decimal?.[1] ?? '').padEnd(2, '0'));
  return Number.isSafeInteger(cents) ? (clean.includes('-') && cents ? -cents : cents) : null;
}

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const formatBRL = (cents: number) => brl.format(cents / 100);

/** "3x de R$ 50,00" ou "1x de R$ 33,34 + 2x de R$ 33,33". */
export function describeParts(values: number[]): string {
  const groups: [number, number][] = [];
  for (const value of values) {
    const last = groups.at(-1);
    if (last?.[1] === value) last[0]++;
    else groups.push([1, value]);
  }
  return groups.map(([count, value]) => `${count}x de ${formatBRL(value)}`).join(' + ');
}
