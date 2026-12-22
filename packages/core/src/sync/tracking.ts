import type { Query, SyncDb } from './sql';

export type Table = { name: string; columns: string[]; key: string[] };

const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;
export { quote };

/** Todas as tabelas do app, com as colunas da chave. */
export async function tables(query: Query): Promise<Table[]> {
  const names = await query(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND name NOT LIKE 'sync\\_%' ESCAPE '\\' AND name NOT LIKE '\\_\\_%' ESCAPE '\\' ORDER BY name",
  );
  const list: Table[] = [];
  for (const { name } of names) {
    const info = await query(`PRAGMA table_info(${quote(String(name))})`);
    list.push({
      name: String(name),
      columns: info.map((c) => String(c.name)),
      key: info.filter((c) => Number(c.pk) > 0).sort((a, b) => Number(a.pk) - Number(b.pk)).map((c) => String(c.name)),
    });
  }
  return list;
}

export const keyExpr = (table: Table, prefix: string) => `json_array(${table.key.map((k) => `${prefix}${quote(k)}`).join(', ')})`;

const NOW = "CAST(unixepoch('subsec') * 1000 AS INTEGER)";
const WATCHING = 'WHEN (SELECT applying FROM sync_state) = 0';

/** `field`: `*` linha criada, `-` linha apagada, ou o nome da coluna alterada */
// apaga e insere em vez de `OR REPLACE`: dentro de uma ação de chave estrangeira o SQLite ignora o `OR REPLACE`
const log = (table: Table, key: string, field: string, condition = '') => `
  UPDATE sync_state SET seq = seq + 1;
  DELETE FROM sync_changes WHERE tbl = '${table.name}' AND pk = ${key} AND field = '${field}'${condition && ` AND ${condition}`};
  INSERT INTO sync_changes (tbl, pk, field, at, seq)
  SELECT '${table.name}', ${key}, '${field}', ${NOW}, seq FROM sync_state ${condition && `WHERE ${condition}`};`;

/** Passa a anotar o que muda. Pode rodar a cada abertura: recria os gatilhos para o schema atual. */
export async function installTracking(db: SyncDb) {
  await db.transaction(async (query) => {
    await query('CREATE TABLE IF NOT EXISTS sync_state (seq INTEGER NOT NULL, applying INTEGER NOT NULL)');
    await query('INSERT INTO sync_state SELECT 0, 0 WHERE NOT EXISTS (SELECT 1 FROM sync_state)');
    await query(
      'CREATE TABLE IF NOT EXISTS sync_changes (tbl TEXT NOT NULL, pk TEXT NOT NULL, field TEXT NOT NULL, at INTEGER NOT NULL, seq INTEGER NOT NULL, PRIMARY KEY (tbl, pk, field))',
    );
    for (const table of await tables(query)) {
      const trigger = (kind: string, event: string, body: string) => [
        `DROP TRIGGER IF EXISTS sync_${kind}_${table.name}`,
        `CREATE TRIGGER sync_${kind}_${table.name} AFTER ${event} ON ${quote(table.name)} ${WATCHING} BEGIN ${body} END`,
      ];
      const fields = table.columns.filter((c) => !table.key.includes(c));
      const statements = [
        ...trigger(
          'insert',
          'INSERT',
          `DELETE FROM sync_changes WHERE tbl = '${table.name}' AND pk = ${keyExpr(table, 'NEW.')};${log(table, keyExpr(table, 'NEW.'), '*')}`,
        ),
        ...trigger(
          'delete',
          'DELETE',
          `DELETE FROM sync_changes WHERE tbl = '${table.name}' AND pk = ${keyExpr(table, 'OLD.')};${log(table, keyExpr(table, 'OLD.'), '-')}`,
        ),
        ...(fields.length
          ? trigger(
              'update',
              'UPDATE',
              fields.map((c) => log(table, keyExpr(table, 'NEW.'), c, `OLD.${quote(c)} IS NOT NEW.${quote(c)}`)).join(''),
            )
          : []),
      ];
      for (const statement of statements) await query(statement);
    }
  });
}
