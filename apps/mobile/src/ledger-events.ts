/** Quem mexe nos dados por fora de uma tela avisa por aqui. */
const listeners = new Set<() => void>();

/** Avisa quando os dados mudarem por fora da tela; devolve como parar de avisar. */
export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
export const changed = () => listeners.forEach((reload) => reload());
