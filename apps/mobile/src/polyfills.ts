import { getRandomValues, randomUUID } from 'expo-crypto';

// o Hermes não tem o `crypto` usado pelas regras compartilhadas e pela cifra da sincronização
const target = globalThis as unknown as { crypto?: { randomUUID?: unknown; getRandomValues?: unknown } };
target.crypto ??= {};
target.crypto.randomUUID ??= randomUUID;
target.crypto.getRandomValues ??= getRandomValues;

// o Hermes não tem AbortSignal.timeout, usado pelos clientes da Pluggy e da IA
AbortSignal.timeout ??= (ms: number) => {
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
};
