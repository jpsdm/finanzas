/**
 * Score do próprio app, calculado só com o que você registrou. Não é o score de nenhum birô:
 * os pesos são nossos, e cada curva é visível para dar para conferir.
 */
export type FactorId = 'payments' | 'debt' | 'limit' | 'reserve' | 'surplus';

export const FACTORS: Record<FactorId, { label: string; weight: number }> = {
  payments: { label: 'Pagamentos em dia', weight: 35 },
  debt: { label: 'Renda comprometida com parcelas', weight: 25 },
  limit: { label: 'Uso do limite dos cartões', weight: 15 },
  reserve: { label: 'Reserva de emergência', weight: 15 },
  surplus: { label: 'Sobra no fim do mês', weight: 10 },
};

/** Parcela que os bancos costumam aceitar: prática de mercado, não uma regra do Banco Central. */
export const DEBT_SHARE_REFERENCE = 0.3;

/** Liga os pontos [valor, nota]; fora do intervalo, vale a ponta. */
function curve(points: [number, number][], x: number): number {
  const first = points[0]!;
  if (x <= first[0]) return first[1];
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i]!;
    const [x0, y0] = points[i - 1]!;
    if (x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return points.at(-1)![1];
}

/** Cada nota vai de 0 a 100. */
export const factorScore = {
  /** eventos: atrasos ou juros nos últimos 12 meses; overdue: contas vencidas agora */
  payments: (events: number, overdue: number) => Math.max(0, 100 - 25 * events - 15 * overdue),
  debt: (share: number) => curve([[0, 100], [0.15, 85], [0.3, 60], [0.4, 30], [0.5, 0]], share),
  limit: (used: number) => curve([[0.1, 100], [0.3, 90], [0.5, 65], [0.8, 30], [1, 0]], used),
  reserve: (months: number) => curve([[0, 0], [1, 35], [3, 70], [6, 100]], months),
  surplus: (rate: number) => curve([[-0.2, 0], [0, 40], [0.1, 70], [0.2, 100]], rate),
};

export const BANDS = [
  { from: 0, label: 'Crítico', tone: 'bad' },
  { from: 300, label: 'Atenção', tone: 'warn' },
  { from: 500, label: 'Estável', tone: 'warn' },
  { from: 700, label: 'Forte', tone: 'good' },
  { from: 850, label: 'Muito forte', tone: 'good' },
] as const;

export const bandOf = (score: number) => BANDS.findLast((b) => score >= b.from)!;

/** Fator sem dados (null) sai da conta, e os pesos dos outros são redistribuídos. */
export function combine(scores: Record<FactorId, number | null>) {
  let weight = 0;
  let sum = 0;
  for (const id of Object.keys(FACTORS) as FactorId[]) {
    const score = scores[id];
    if (score === null) continue;
    weight += FACTORS[id].weight;
    sum += FACTORS[id].weight * score;
  }
  return { score: weight ? Math.round((sum / weight) * 10) : null, coverage: weight / 100 };
}

export function median(values: number[]): number {
  return quantile(values, 0.5);
}

export function quantile(values: number[], q: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const at = (sorted.length - 1) * q;
  const low = Math.floor(at);
  return Math.round(sorted[low]! + (sorted[Math.ceil(at)]! - sorted[low]!) * (at - low));
}

/** O que a Serasa diz usar (página dela atualizada em 29/05/2025) e quanto disso o app enxerga. */
export const SERASA_SOURCE = 'https://www.serasa.com.br/score/blog/como-calculado-score/';
export const SERASA_FACTORS = [
  { label: 'Pagamentos', weight: 29, seen: 'em parte', note: 'Só o que você registrou ou o banco importou' },
  { label: 'Experiência no mercado', weight: 24, seen: 'não', note: 'Tempo de relacionamento com o mercado de crédito' },
  { label: 'Dívidas', weight: 21, seen: 'não', note: 'Negativações no CPF' },
  { label: 'Busca por crédito', weight: 12, seen: 'não', note: 'Consultas feitas ao seu CPF' },
  { label: 'Informações cadastrais', weight: 8, seen: 'não', note: 'Dados do seu cadastro' },
  { label: 'Contratos', weight: 6, seen: 'não', note: 'Contratos de crédito registrados' },
] as const;
