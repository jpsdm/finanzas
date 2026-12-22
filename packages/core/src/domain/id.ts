import { sha1 } from './sha1';

let last = 0;

/** Daqui para cima só ids calculados da chave natural; `newId` não chega lá antes de 2100. */
export const NATURAL = 2 ** 52;

/** O mesmo registro criado no PC e no celular (a mesma transação do banco, a mesma tag) nasce com o mesmo id. */
export const naturalId = (...key: (string | number)[]) => NATURAL + parseInt(sha1(JSON.stringify(key)).slice(0, 13), 16);

/**
 * Id de linha nova, gerado pelo app: PC e celular criam registros ao mesmo tempo sem repetir número.
 * Cresce com o relógio (milissegundos × 1024 + sorteio) e cabe com folga num inteiro do JavaScript.
 */
export function newId(now = Date.now()): number {
  last = Math.max(last + 1, now * 1024 + Math.floor(Math.random() * 1024));
  return last;
}
