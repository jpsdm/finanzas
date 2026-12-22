let last = 0;

/**
 * Id de linha nova, gerado pelo app: PC e celular criam registros ao mesmo tempo sem repetir número.
 * Cresce com o relógio (milissegundos × 1024 + sorteio) e cabe com folga num inteiro do JavaScript.
 */
export function newId(now = Date.now()): number {
  last = Math.max(last + 1, now * 1024 + Math.floor(Math.random() * 1024));
  return last;
}
