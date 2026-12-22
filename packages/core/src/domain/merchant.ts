/** Palavras que não dizem com quem foi o gasto. */
const GENERIC = new Set(
  'pix ted doc transferencia transf enviado enviada recebido recebida pagamento pag pgto boleto compra debito credito cartao de da do para no na em efetuado efetuada visa mastercard elo docto rem des com br ltda'.split(' '),
);

/** Descrição sem parcela, data, número e prefixo de maquininha, para comparar compras do mesmo lugar. */
export function normalizeDescription(description: string): string {
  return description
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/^(pag|pg|mp|ec|pp|dl|sumup|ton|cielo|stone)\s*\*\s*/, '')
    .replace(/\bparc(ela)?\.?\s*\d+(\s*(de|\/)\s*\d+)?/g, ' ')
    .replace(/\b\d{1,2}\/\d{1,2}(\/\d{2,4})?\b/g, ' ')
    .replace(/\d[\d.\-/]{2,}/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Chave de aprendizado; vazia quando a descrição é genérica demais para ensinar algo. */
export function merchantKey(description: string): string {
  const key = normalizeDescription(description);
  return key.split(' ').some((word) => word.length > 1 && !GENERIC.has(word)) ? key : '';
}

/** PIX e TED costumam trazer nome de pessoa: só o seu histórico decide. */
export const isPersonTransfer = (description: string) => /\b(pix|ted|doc|transferencia|transf)\b/.test(normalizeDescription(description));

const words = (key: string) => new Set(key.split(' ').filter((w) => !GENERIC.has(w)));

/** Só as palavras que dizem com quem foi o gasto. */
export const meaningful = (key: string) => [...words(key)];

/** Quanto duas chaves se parecem, de 0 a 1. */
export function similarity(a: string, b: string): number {
  const x = words(a);
  const y = words(b);
  const common = [...x].filter((w) => y.has(w)).length;
  return common ? common / (x.size + y.size - common) : 0;
}
