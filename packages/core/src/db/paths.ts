import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** Pasta do repositório (ou /app na imagem Docker), de onde quer que o processo tenha partido. */
export function repoRoot(from = process.cwd()): string {
  if (existsSync(join(from, 'packages', 'core', 'drizzle'))) return from;
  const parent = dirname(from);
  if (parent === from) throw new Error('Não encontrei a pasta do finanzas');
  return repoRoot(parent);
}

export const migrationsDir = () => join(repoRoot(), 'packages', 'core', 'drizzle');
