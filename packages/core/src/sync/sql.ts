/** O mínimo que a sincronização pede do banco; cada app liga no seu driver. */
export type Value = string | number | null;
export type Row = Record<string, Value>;
export type Query = (sql: string, params?: Value[]) => Promise<Row[]>;
export type SyncDb = {
  query: Query;
  /** tudo ou nada; nada de fora entra no meio */
  transaction<T>(run: (query: Query) => Promise<T>): Promise<T>;
};
