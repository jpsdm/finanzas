/**
 * Pix no crédito chega como três lançamentos: o valor entra na conta, sai para a pessoa
 * e é cobrado (com taxa) no cartão. O gasto é só o do cartão.
 */

const plain = (text: string) =>
  text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export const isPixCredit = (description: string) => /valor adicionado.*pix no credito/.test(plain(description));

const outName = (description: string) => plain(description.replace(/^.*\|/, '').replace(/transfer[eê]ncia enviada( pelo pix)?/i, ''));
const chargeName = (description: string) => plain(description.replace(/\d+\s*\/\s*\d+\s*$/, '').replace(/pix no cr[eé]dito/i, ''));

export function sameRecipient(out: string, charge: string): boolean {
  const a = outName(out);
  const b = chargeName(charge);
  if (!a || !b) return false;
  // o cartão costuma cortar nomes longos
  return a === b || (Math.min(a.length, b.length) >= 8 && (a.startsWith(b) || b.startsWith(a))) || ` ${b} `.includes(` ${a} `);
}

export type Leg = { id: number; date: string; cents: number; accountId: number; description: string; connectionId: number | null };

const days = (a: Leg, b: Leg) => Math.abs(Date.parse(a.date) - Date.parse(b.date)) / 86_400_000;

/** A compra do cartão pode ser a deste Pix: nunca menor, nem absurdamente maior. */
const fits = (pix: Leg, charge: Leg) =>
  charge.cents >= pix.cents &&
  charge.cents <= pix.cents * 2.5 &&
  days(pix, charge) <= 2 &&
  (pix.connectionId === null || charge.connectionId === null || pix.connectionId === charge.connectionId);

/**
 * Junta só quando não há dúvida: um único destinatário e valor possível.
 * Em `charges`, `cents` é o total da compra (todas as parcelas).
 */
export function matchPix(incomes: Leg[], outs: Leg[], charges: Leg[]) {
  const links: { incomeId: number; outId: number; chargeId: number }[] = [];
  const used = new Set<number>();
  let waiting = [...incomes].sort((a, b) => b.cents - a.cents || a.date.localeCompare(b.date));

  const options = (income: Leg) =>
    outs
      .filter((o) => !used.has(o.id) && o.accountId === income.accountId && o.cents === income.cents && days(o, income) <= 2)
      .flatMap((out) =>
        charges
          .filter((c) => !used.has(c.id) && fits(income, c) && sameRecipient(out.description, c.description))
          .map((charge) => ({ out, charge, key: `${outName(out.description)}|${charge.cents}` })),
      );

  for (let progress = true; progress; ) {
    progress = false;
    for (const income of waiting) {
      const found = options(income);
      if (!found.length || new Set(found.map((x) => x.key)).size > 1) continue;
      const best = found.sort((a, b) => days(a.out, income) + days(a.charge, income) - days(b.out, income) - days(b.charge, income))[0]!;
      // outro Pix, de outro valor, que só tem esta compra: não dá para saber de qual ela é
      const disputed = waiting.some((other) => {
        if (other.cents === income.cents) return false;
        const theirs = options(other);
        return theirs.length > 0 && theirs.every((x) => x.charge.id === best.charge.id);
      });
      if (disputed) continue;
      links.push({ incomeId: income.id, outId: best.out.id, chargeId: best.charge.id });
      [income.id, best.out.id, best.charge.id].forEach((id) => used.add(id));
      waiting = waiting.filter((x) => x.id !== income.id);
      progress = true;
    }
  }
  return links;
}
