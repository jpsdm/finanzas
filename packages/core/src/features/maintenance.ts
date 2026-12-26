/** Quanto os dados ocupam e como apagar tudo. Serve ao computador e ao celular. */
import { quote, tables } from '../sync/tracking';
import type { Query } from '../sync/sql';

const GROUPS: [label: string, counted: string[], alsoSized: string[]][] = [
  ['Lançamentos', ['entries'], ['entry_tags', 'reconciliations']],
  ['Extrato do banco', ['bank_transactions'], ['bills']],
  ['Contas e cartões', ['accounts'], ['connections']],
  ['Categorias e tags', ['categories', 'tags'], []],
  ['Contas fixas e limites', ['recurrences', 'budgets'], []],
  ['Divisões e reembolsos', ['shares', 'settlements'], ['people']],
  ['Agenda e preferências', ['agenda_events'], ['settings', 'ai_categories']],
];

export type Usage = {
  totalBytes: number;
  /** o motor não mede por tabela: o tamanho por tipo é a soma do conteúdo, sem índices */
  estimated: boolean;
  groups: { label: string; records: number; bytes: number }[];
};

export async function storageUsage(query: Query): Promise<Usage> {
  const number = async (sql: string) => Number(Object.values((await query(sql))[0] ?? {})[0] ?? 0);
  const all = await tables(query);
  let measured: Map<string, number> | null = null;
  try {
    const rows = await query('SELECT m.tbl_name AS tbl, sum(d.pgsize) AS bytes FROM dbstat d JOIN sqlite_master m ON m.name = d.name GROUP BY m.tbl_name');
    measured = new Map(rows.map((r) => [String(r.tbl), Number(r.bytes)]));
  } catch {
    // dbstat é opcional no SQLite
  }
  const size = async (name: string) => {
    if (measured) return measured.get(name) ?? 0;
    const table = all.find((t) => t.name === name);
    if (!table) return 0;
    const sum = table.columns.map((c) => `coalesce(length(CAST(${quote(c)} AS BLOB)), 0)`).join(' + ');
    return number(`SELECT sum(${sum}) FROM ${quote(name)}`);
  };
  const groups = [];
  for (const [label, counted, alsoSized] of GROUPS) {
    let records = 0;
    let bytes = 0;
    for (const name of counted) records += await number(`SELECT count(*) FROM ${quote(name)}`);
    for (const name of [...counted, ...alsoSized]) bytes += await size(name);
    groups.push({ label, records, bytes });
  }
  return { totalBytes: (await number('PRAGMA page_count')) * (await number('PRAGMA page_size')), estimated: !measured, groups };
}

export const formatBytes = (bytes: number) =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 * 1024
      ? `${Math.round(bytes / 1024)} KB`
      : `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;

/**
 * Os comandos que esvaziam o banco, para rodar numa transação com as chaves estrangeiras desligadas.
 * Os gatilhos da sincronização saem antes: apagar aqui não pode apagar no outro aparelho. Este fica
 * despareado (e o token dos agentes também some).
 */
export async function resetStatements(query: Query): Promise<string[]> {
  const master = await query("SELECT type, name FROM sqlite_master WHERE type IN ('table', 'trigger') AND name LIKE 'sync!_%' ESCAPE '!'");
  const named = (type: string) => master.filter((r) => r.type === type).map((r) => quote(String(r.name)));
  return [
    ...named('trigger').map((name) => `DROP TRIGGER ${name}`),
    ...named('table').map((name) => `DELETE FROM ${name}`),
    ...(await tables(query)).map((t) => `DELETE FROM ${quote(t.name)}`),
  ];
}
