import { randomUUID } from 'expo-crypto';

// o Hermes não tem crypto.randomUUID, usado pelas regras compartilhadas
const target = globalThis as unknown as { crypto?: { randomUUID?: () => string } };
target.crypto ??= {};
target.crypto.randomUUID ??= randomUUID;
