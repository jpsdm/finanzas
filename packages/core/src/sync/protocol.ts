import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { managedNonce, bytesToUtf8, utf8ToBytes } from '@noble/ciphers/utils.js';
import type { Change } from './merge';

export const SYNC_PORT = 3211;
export const PATH = '/sync';
/** o celular pergunta aqui se o computador pediu uma sincronização */
export const CHECK_PATH = '/check';

/** quem é o aparelho, para o computador mostrar; `id` é fixo por instalação */
export type PhoneInfo = { id: string; kind: 'phone' | 'tablet' | 'desktop'; model: string; ip: string };
export type Check = { device: string };
export type CheckReply = { wanted: boolean };

export type Request = {
  version: 1;
  /** quem pede, e o número deste pedido: só cresce, para um pedido gravado na rede não valer de novo */
  device: string;
  counter: number;
  /** migrations aplicadas: os dois lados precisam do mesmo formato */
  schema: number;
  /** relógio de quem manda, para compensar a diferença */
  clock: number;
  /** null = primeira vez, pede a cópia inteira */
  since: number | null;
  changes: Change[];
  info?: PhoneInfo;
};
export type Response =
  | { ok: true; counter: number; clock: number; seq: number; changes: Change[]; applied: number; conflicts: string[] }
  | { ok: false; error: string };

const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
const unhex = (text: string) => Uint8Array.from(text.match(/../g) ?? [], (pair) => parseInt(pair, 16));

export const newKey = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const cipher = (key: string) => managedNonce(xchacha20poly1305)(unhex(key));

/** Cifra e autentica: na rede Wi-Fi só passa isto, e sem a chave não se lê nem se forja. */
export const seal = (key: string, message: Request | Response | Check | CheckReply): Uint8Array => cipher(key).encrypt(utf8ToBytes(JSON.stringify(message)));

export function open<T extends Request | Response | Check | CheckReply>(key: string, bytes: Uint8Array): T {
  try {
    return JSON.parse(bytesToUtf8(cipher(key).decrypt(bytes))) as T;
  } catch {
    throw new Error('Chave de pareamento não confere. Pareie de novo');
  }
}

export type Pairing = { host: string; port: number; key: string };
export const pairingCode = ({ host, port, key }: Pairing) => `finanzas://sync?host=${encodeURIComponent(host)}&port=${port}&key=${key}`;

export function parsePairing(code: string): Pairing {
  const match = /^finanzas:\/\/sync\?host=([^&]+)&port=(\d+)&key=([0-9a-f]{64})$/.exec(code.trim());
  if (!match) throw new Error('Este não é um código de pareamento do finanzas');
  return { host: decodeURIComponent(match[1]!), port: Number(match[2]), key: match[3]! };
}
