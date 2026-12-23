import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { createClient } from '@libsql/client';
import { migrationsDir } from '@finanzas/core/db/paths';
import { databaseUrl } from '@/db/client';
import { getTableColumns, getTableName, is, Table } from 'drizzle-orm';
import { openDb, type Database } from '@/db/client';
import * as schema from '@finanzas/core/db/schema';

const tables = Object.values(schema)
  .filter((value) => is(value, Table))
  .map((table) => ({ name: getTableName(table), columns: Object.values(getTableColumns(table)).map((c) => c.name) }));

const tempFile = () => join(tmpdir(), `finanzas-${randomUUID()}.db`);
const remove = (path: string) => {
  // no Windows o arquivo pode continuar preso por um instante; fica no temporário
  try {
    rmSync(path, { force: true });
  } catch {}
};

/** Onde o banco atual está gravado, para guardar as cópias ao lado dele. */
const dataDir = () => dirname(databaseUrl().replace(/^file:/, ''));

/** Cópia consistente do banco, mesmo com o app gravando. */
export async function copyTo(db: Database, path: string) {
  // grava ao lado e troca no fim: o destino pode já existir, e o VACUUM INTO não sobrescreve
  const partial = `${path}.${randomUUID()}`;
  await db.$client.execute({ sql: 'VACUUM INTO ?', args: [partial] });
  withoutSync(partial);
  renameSync(partial, path);
}

/** A chave de pareamento e o registro de mudanças são deste aparelho: não vão em cópia nenhuma. */
function withoutSync(path: string) {
  // o SQLite do Node solta o arquivo ao fechar; o libsql o segura no Windows e a troca falharia
  const copy = new DatabaseSync(path);
  try {
    const rows = copy.prepare("SELECT type, name FROM sqlite_master WHERE type IN ('table', 'trigger') AND name LIKE 'sync\\_%' ESCAPE '\\'").all();
    if (!rows.length) return;
    // gatilhos primeiro: eles escrevem nas tabelas
    for (const type of ['trigger', 'table']) {
      for (const row of rows.filter((r) => r.type === type)) copy.exec(`DROP ${type === 'table' ? 'TABLE' : 'TRIGGER'} "${row.name}"`);
    }
    // sem isto a chave continuaria legível nas páginas livres do arquivo
    copy.exec('VACUUM');
  } finally {
    copy.close();
  }
}

export async function exportBackup(db: Database): Promise<Uint8Array<ArrayBuffer>> {
  const path = tempFile();
  try {
    await copyTo(db, path);
    return new Uint8Array(readFileSync(path));
  } finally {
    remove(path);
  }
}

/** Confere se o arquivo é um backup deste app que esta versão sabe ler. */
async function check(path: string) {
  const client = createClient({ url: pathToFileURL(path).href });
  try {
    const integrity = await client.execute('PRAGMA integrity_check');
    if (integrity.rows[0]?.[0] !== 'ok') throw new Error('O arquivo está corrompido');
    // a cópia é feita sem conferir as chaves, então o arquivo precisa chegar consistente
    if ((await client.execute('PRAGMA foreign_key_check')).rows.length) throw new Error('O arquivo está corrompido');
    const names = new Set((await client.execute("SELECT name FROM sqlite_master WHERE type = 'table'")).rows.map((r) => r[0]));
    if (!['accounts', 'entries', 'categories', '__drizzle_migrations'].every((n) => names.has(n))) {
      throw new Error('Este arquivo não é um backup do finanzas');
    }
    const applied = Number((await client.execute('SELECT count(*) FROM __drizzle_migrations')).rows[0]![0]);
    const known = (JSON.parse(readFileSync(join(migrationsDir(), 'meta', '_journal.json'), 'utf8')) as { entries: unknown[] }).entries.length;
    if (applied > known) throw new Error('O backup é de uma versão mais nova do app: atualize antes de importar');
  } finally {
    client.close();
  }
}

/**
 * Troca todos os dados pelos do backup, numa transação só. Antes, guarda uma cópia do que
 * existe hoje. Backups antigos são atualizados para o formato atual antes da cópia.
 */
export async function restoreBackup(db: Database, bytes: Uint8Array): Promise<{ savedAt: string }> {
  const syncing = (globalThis as { finanzasSyncing?: Map<number, unknown> }).finanzasSyncing;
  if (syncing?.size) throw new Error('Há uma sincronização em andamento. Tente de novo em instantes');
  if (new TextDecoder().decode(bytes.subarray(0, 15)) !== 'SQLite format 3') {
    throw new Error('Este arquivo não é um backup do finanzas');
  }
  const path = tempFile();
  writeFileSync(path, bytes);
  try {
    await check(path);
    const source = await openDb(pathToFileURL(path).href);
    const data = [];
    try {
      for (const table of tables) {
        const columns = table.columns.map((c) => `"${c}"`).join(', ');
        const { rows } = await source.$client.execute(`SELECT ${columns} FROM "${table.name}"`);
        data.push({ ...table, columns, rows: rows.map((row) => table.columns.map((c) => row[c] ?? null)) });
      }
    } finally {
      source.$client.close();
    }

    mkdirSync(dataDir(), { recursive: true });
    const savedAt = join(dataDir(), `antes-de-importar-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
    await copyTo(db, savedAt);

    // `migrate` roda numa transação com as chaves desligadas. Ligadas, cada linha apagada ou
    // gravada reconfere a tabela de lançamentos inteira, e um banco grande trava o app por minutos.
    await db.$client.migrate([
      ...data.map((table) => `DELETE FROM "${table.name}"`),
      ...data.flatMap((table) => {
        const sql = `INSERT INTO "${table.name}" (${table.columns}) VALUES (${table.rows[0]?.map(() => '?').join(', ')})`;
        return table.rows.map((args) => ({ sql, args }));
      }),
    ]);
    return { savedAt };
  } finally {
    remove(path);
  }
}
