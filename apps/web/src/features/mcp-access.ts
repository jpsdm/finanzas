/** Quem pode usar o servidor MCP. O app não tem login, então ele nasce desligado e exige um token. */
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { libsqlSync } from '@finanzas/core/sync/libsql';
import { getDb } from '@/db/client';

/** o token fica numa tabela `sync_`, que não vai para o celular nem para o backup */
async function query() {
  const db = libsqlSync((await getDb()).$client);
  await db.query('CREATE TABLE IF NOT EXISTS sync_mcp (id INTEGER PRIMARY KEY CHECK (id = 1), token TEXT NOT NULL)');
  return db;
}

export async function mcpToken(): Promise<string | null> {
  const [row] = await (await query()).query('SELECT token FROM sync_mcp');
  return row ? String(row.token) : null;
}

/** Liga, ou troca o token (o antigo deixa de valer). */
export async function newMcpToken() {
  const token = randomBytes(24).toString('base64url');
  await (await query()).query('INSERT INTO sync_mcp VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET token = excluded.token', [token]);
  return token;
}

export const disableMcp = async () => void (await (await query()).query('DELETE FROM sync_mcp'));

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);
const hostOf = (url: string) => {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
};

/**
 * Só o próprio computador: um site aberto no navegador não pode chamar o app
 * (`Origin`), nem fingir ser local apontando um domínio para 127.0.0.1 (`Host`).
 */
export async function refusal(request: Request): Promise<Response | null> {
  const origin = request.headers.get('origin');
  if (!LOCAL.has(hostOf(`http://${request.headers.get('host')}`)) || (origin && !LOCAL.has(hostOf(origin)))) {
    return new Response('Só responde neste computador.', { status: 403 });
  }
  const token = await mcpToken();
  if (!token) return new Response('O servidor MCP está desligado. Ligue em Configurações > Agentes.', { status: 404 });
  const sent = Buffer.from(request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '');
  const expected = Buffer.from(token);
  if (sent.length !== expected.length || !timingSafeEqual(sent, expected)) {
    return new Response('Token inválido.', { status: 401, headers: { 'www-authenticate': 'Bearer' } });
  }
  return null;
}
