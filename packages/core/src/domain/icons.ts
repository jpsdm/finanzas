/** Ícone de uma categoria sem escolha salva, pelo nome. Web e celular usam a mesma regra. */
const BY_NAME: [RegExp, string][] = [
  [/^outr[oa]s?\b/i, 'other'],
  [/\bcasa\b|moradia|aluguel|condom/i, 'house'], [/mercado|super|feira/i, 'cart'], [/aliment|restaur|lanche|ifood/i, 'food'],
  [/transporte|uber|[oô]nibus/i, 'bus'], [/carro|ve[ií]culo|autom/i, 'car'], [/combust/i, 'fuel'], [/sa[uú]de/i, 'health'],
  [/farm[aá]c/i, 'pill'], [/academia|esporte/i, 'gym'], [/pet/i, 'pet'], [/assinat|servi[cç]/i, 'subscription'],
  [/viag/i, 'plane'], [/lazer|divers/i, 'ticket'], [/d[ií]vida|empr[eé]st/i, 'receipt'], [/imposto|taxa/i, 'percent'],
  [/invest/i, 'chart'], [/reembols/i, 'refund'], [/casal|fam[ií]lia/i, 'users'], [/cart[aã]o/i, 'card'],
  [/sal[aá]rio/i, 'star'], [/rendiment/i, 'trend'], [/receita/i, 'money'], [/educa|curso|escola/i, 'school'],
  [/roupa|vestu/i, 'shirt'], [/presente/i, 'gift'], [/internet/i, 'wifi'], [/luz|energia/i, 'energy'],
];

export const guessIcon = (name: string) => BY_NAME.find(([re]) => re.test(name))?.[1] ?? 'tag';
