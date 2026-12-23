import { NATURAL } from '../domain/id';
import type { Query, Row, SyncDb, Value } from './sql';
import { quote, tables, type Table } from './tracking';

export type Change = {
  table: string;
  key: Value[];
  /** apagada neste instante */
  deletedAt?: number;
  row?: Row;
  /** quando cada campo mudou; `*` vale para a linha toda */
  stamps?: Record<string, number>;
};
export type Applied = { changed: number; conflicts: string[] };

/** campos que só fazem sentido juntos */
const GROUPS: Record<string, string[][]> = {
  entries: [['category_id', 'category_source', 'category_set_at']],
};

/** Criadas sozinhas (importação do banco, conta fixa): não desfazem o que você apagou. */
const AUTOMATIC = new Set(['entries', 'bank_transactions']);
const automatic = (table: Table, key: Value[]) => AUTOMATIC.has(table.name) && Number(key[0]) >= NATURAL;
/** ninguém mexeu depois de criar */
const untouched = (stamps: Record<string, number>) => Object.keys(stamps).every((f) => f === '*');

const where = (table: Table) => table.key.map((k) => `${quote(k)} IS ?`).join(' AND ');
const find = async (query: Query, table: Table, key: Value[]) =>
  (await query(`SELECT * FROM ${quote(table.name)} WHERE ${where(table)}`, key))[0];

async function stampsOf(query: Query, table: string, pk: string) {
  const rows = await query('SELECT field, at FROM sync_changes WHERE tbl = ? AND pk = ?', [table, pk]);
  return Object.fromEntries(rows.map((r) => [String(r.field), Number(r.at)]));
}

async function record(query: Query, table: string, pk: string, field: string, at: number) {
  await query('UPDATE sync_state SET seq = seq + 1');
  await query('INSERT OR REPLACE INTO sync_changes (tbl, pk, field, at, seq) SELECT ?, ?, ?, ?, seq FROM sync_state', [table, pk, field, at]);
}

export const latestSeq = async (query: Query) => Number((await query('SELECT seq FROM sync_state'))[0]!.seq);

/** O que mudou aqui depois de `since`. */
export async function changesSince(db: SyncDb, since: number): Promise<Change[]> {
  return db.transaction(async (query) => {
    const byName = new Map((await tables(query)).map((t) => [t.name, t]));
    const changed = await query('SELECT DISTINCT tbl, pk FROM sync_changes WHERE seq > ?', [since]);
    const list: Change[] = [];
    for (const { tbl, pk } of changed) {
      const table = byName.get(String(tbl));
      if (!table) continue;
      const key = JSON.parse(String(pk)) as Value[];
      const stamps = await stampsOf(query, table.name, String(pk));
      if (stamps['-'] !== undefined) list.push({ table: table.name, key, deletedAt: stamps['-'] });
      else {
        const row = await find(query, table, key);
        if (row) list.push({ table: table.name, key, row, stamps });
      }
    }
    return list;
  });
}

/** Tudo o que existe, para um aparelho que está começando. */
export async function snapshot(db: SyncDb): Promise<{ changes: Change[]; seq: number }> {
  return db.transaction(async (query) => {
    const changes: Change[] = [];
    for (const table of await tables(query)) {
      for (const row of await query(`SELECT * FROM ${quote(table.name)}`)) {
        const key = table.key.map((k) => row[k]!);
        changes.push({ table: table.name, key, row, stamps: await stampsOf(query, table.name, JSON.stringify(key)) });
      }
    }
    return { changes, seq: await latestSeq(query) };
  });
}

async function insert(query: Query, table: Table, row: Row) {
  const columns = table.columns.filter((c) => c in row);
  await query(
    `INSERT INTO ${quote(table.name)} (${columns.map(quote).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
    columns.map((c) => row[c]!),
  );
}

async function upsert(query: Query, table: Table, change: Change, offset: number): Promise<boolean> {
  const pk = JSON.stringify(change.key);
  const theirs = Object.fromEntries(Object.entries(change.stamps ?? {}).map(([f, at]) => [f, at + offset]));
  const mine = await stampsOf(query, table.name, pk);
  const local = await find(query, table, change.key);
  if (!local) {
    // apaguei depois da última edição do outro lado: continua apagada
    if (mine['-'] !== undefined && mine['-'] >= Math.max(0, ...Object.values(theirs))) return false;
    if (mine['-'] !== undefined && automatic(table, change.key) && untouched(theirs)) return false;
    await insert(query, table, change.row!);
    await query('DELETE FROM sync_changes WHERE tbl = ? AND pk = ?', [table.name, pk]);
    for (const [field, at] of Object.entries({ '*': theirs['*'] ?? 0, ...theirs })) await record(query, table.name, pk, field, at);
    return true;
  }
  // edição vale mais que criação: o mesmo registro importado depois no outro aparelho não apaga o que você mudou
  const at = (stamps: Record<string, number>, fields: string[]) => {
    const edits = fields.flatMap((f) => (stamps[f] === undefined ? [] : [stamps[f]]));
    return edits.length ? { edited: true, when: Math.max(...edits) } : { edited: false, when: stamps['*'] ?? 0 };
  };
  const grouped = GROUPS[table.name] ?? [];
  const units = [
    ...grouped,
    ...table.columns.filter((c) => !table.key.includes(c) && !grouped.some((g) => g.includes(c))).map((c) => [c]),
  ];
  let changed = false;
  for (const fields of units) {
    if (fields.every((f) => local[f] === change.row![f])) continue;
    const their = at(theirs, fields);
    const my = at(mine, fields);
    let wins = their.edited !== my.edited ? their.edited : their.when > my.when;
    // categoria automática nunca troca a que você escolheu
    if (fields.includes('category_source')) {
      const guess = (row: Row) => row.category_source === 'history' || row.category_source === 'ai';
      if (local.category_source === 'user' && guess(change.row!)) wins = false;
      else if (change.row!.category_source === 'user' && guess(local)) wins = true;
    }
    if (!wins) continue;
    const { when } = their;
    await query(
      `UPDATE ${quote(table.name)} SET ${fields.map((f) => `${quote(f)} = ?`).join(', ')} WHERE ${where(table)}`,
      [...fields.map((f) => change.row![f] ?? null), ...change.key],
    );
    // o que só veio da criação continua sendo criação
    if (their.edited) for (const field of fields) await record(query, table.name, pk, field, when);
    changed = true;
  }
  return changed;
}

async function remove(query: Query, table: Table, change: Change, offset: number): Promise<boolean> {
  const pk = JSON.stringify(change.key);
  const when = change.deletedAt! + offset;
  const mine = await stampsOf(query, table.name, pk);
  if (!(await find(query, table, change.key))) return false;
  const edited = Math.max(0, ...Object.entries(mine).map(([, at]) => at));
  if (edited > when && !(automatic(table, change.key) && untouched(mine))) {
    // editei depois que o outro apagou: fica, e volta para ele
    await record(query, table.name, pk, '*', edited);
    return false;
  }
  await query(`DELETE FROM ${quote(table.name)} WHERE ${where(table)}`, change.key);
  await query('DELETE FROM sync_changes WHERE tbl = ? AND pk = ?', [table.name, pk]);
  await record(query, table.name, pk, '-', when);
  return true;
}

/**
 * Referências que ficaram penduradas (um lado apagou o pai, o outro criou o filho):
 * segue a regra da própria chave estrangeira. Roda com os gatilhos ligados, para o outro lado saber.
 */
async function repair(query: Query) {
  for (let round = 0; round < 10; round++) {
    const broken = await query('PRAGMA foreign_key_check');
    if (!broken.length) return;
    for (const v of broken) {
      const name = String(v.table);
      const rule = (await query(`PRAGMA foreign_key_list(${quote(name)})`)).find((f) => Number(f.id) === Number(v.fkid))!;
      if (String(rule.on_delete) === 'SET NULL') {
        await query(`UPDATE ${quote(name)} SET ${quote(String(rule.from))} = NULL WHERE rowid = ?`, [v.rowid!]);
      } else await query(`DELETE FROM ${quote(name)} WHERE rowid = ?`, [v.rowid!]);
    }
  }
}

/**
 * Junta o que veio do outro aparelho: vence a alteração mais recente de cada campo.
 * `offset` é quanto somar ao relógio dele para chegar no daqui.
 * `replace` apaga tudo antes: é a primeira cópia do computador para o celular.
 */
export async function applyChanges(db: SyncDb, changes: Change[], { offset = 0, replace = false } = {}): Promise<Applied> {
  // na primeira cópia, conferir cada chave a cada linha travaria o celular; a conferência fica para o fim
  if (replace) await db.query('PRAGMA foreign_keys = OFF');
  try {
    return await merge(db, changes, offset, replace);
  } finally {
    if (replace) await db.query('PRAGMA foreign_keys = ON');
  }
}

function merge(db: SyncDb, changes: Change[], offset: number, replace: boolean): Promise<Applied> {
  return db.transaction(async (query) => {
    const list = await tables(query);
    const byName = new Map(list.map((t) => [t.name, t]));
    const result: Applied = { changed: 0, conflicts: [] };
    await query('PRAGMA defer_foreign_keys = ON');
    await query('UPDATE sync_state SET applying = 1');
    if (replace) {
      for (const table of list) await query(`DELETE FROM ${quote(table.name)}`);
      await query('DELETE FROM sync_changes');
    }
    // apagar por último: assim uma linha recriada não é levada pela cascata
    for (const change of [...changes].sort((a, b) => Number(a.deletedAt !== undefined) - Number(b.deletedAt !== undefined))) {
      const table = byName.get(change.table);
      if (!table) continue;
      try {
        if (replace) {
          await insert(query, table, change.row!);
          for (const [field, at] of Object.entries(change.stamps ?? {})) await record(query, table.name, JSON.stringify(change.key), field, at + offset);
          result.changed++;
          continue;
        }
        const applied = change.deletedAt !== undefined ? await remove(query, table, change, offset) : await upsert(query, table, change, offset);
        if (applied) result.changed++;
      } catch (error) {
        // ex.: a mesma tag criada nos dois aparelhos
        result.conflicts.push(`${change.table} ${JSON.stringify(change.key)}: ${(error as Error).message}`);
      }
    }
    await query('UPDATE sync_state SET applying = 0');
    await repair(query);
    return result;
  });
}
