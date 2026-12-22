/** As contas da sugestão de limites. A IA só diz onde cortar; quem fecha os números é este arquivo. */

export type PlanCategory = {
  /** 0 = gastos sem categoria: entram na conta, mas não viram limite */
  id: number;
  name: string;
  /** mês de comparação */
  referenceCents: number;
  /** mês em andamento */
  currentCents: number;
  /** já gasto ou já lançado no mês planejado: não há como cortar */
  floorCents: number;
  /** quanto do mês de comparação foi conta fixa ou parcela */
  fixedCents: number;
};

export type Goal = { basis: 'spending' | 'income'; unit: 'value' | 'percent'; amount: number };

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : Math.round((sorted[middle - 1]! + sorted[middle]!) / 2);
};

/** Mês fora da curva (compra grande, mudança) não serve de base: compara com a mediana. */
export const isOutlier = (totals: number[]) => {
  const used = totals.filter((x) => x > 0);
  return used.length >= 3 && totals[0]! > 1.5 * median(used);
};
export const referenceOf = (months: number[], outlier: boolean) => (outlier ? median(months) : (months[0] ?? 0));

/** `amount` em centavos quando é valor, ou em pontos percentuais. */
export function savingOf(goal: Goal, baseCents: number, incomeCents: number): number {
  if (!(goal.amount > 0)) throw new Error('Informe quanto quer economizar');
  if (goal.unit === 'value') return Math.round(goal.amount);
  if (goal.amount >= 100) throw new Error('O percentual precisa ser menor que 100');
  return Math.round(((goal.basis === 'income' ? incomeCents : baseCents) * goal.amount) / 100);
}

/**
 * Leva a proposta da IA para dentro do possível: cada categoria entre o que já está
 * comprometido e o que se costuma gastar, somando o teto da meta.
 */
export function fitPlan(categories: PlanCategory[], proposal: Map<number, number>, ceilingCents: number, future: boolean) {
  const rows = categories.map((c) => {
    const min = c.floorCents;
    const max = Math.max(min, c.referenceCents, future ? c.currentCents : 0);
    const asked = proposal.get(c.id);
    const want = asked !== undefined && Number.isFinite(asked) ? Math.min(max, Math.max(min, Math.round(asked))) : max;
    return { id: c.id, min, max, want };
  });
  const sum = (key: 'min' | 'max' | 'want') => rows.reduce((total, r) => total + r[key], 0);
  const [least, most, wanted] = [sum('min'), sum('max'), sum('want')];
  const goal = Math.min(most, Math.max(least, ceilingCents));
  const limits = new Map(
    rows.map((r) => {
      let value = r.want;
      if (wanted > goal && wanted > least) value = r.min + ((r.want - r.min) * (goal - least)) / (wanted - least);
      else if (wanted < goal && most > wanted) value = r.want + ((r.max - r.want) * (goal - wanted)) / (most - wanted);
      // reais inteiros, sem passar para baixo do que já está comprometido
      return [r.id, Math.max(r.min, Math.floor(value / 100 + 1e-6) * 100)];
    }),
  );
  return { limits, leastCents: least, feasible: ceilingCents >= least };
}
