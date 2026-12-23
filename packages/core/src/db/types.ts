import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';
import type * as schema from './schema';

/** qualquer driver assíncrono serve: libsql no computador, expo-sqlite no celular */
export type Database = BaseSQLiteDatabase<'async', unknown, typeof schema>;
/** banco ou transação em andamento */
export type Db = Database | Parameters<Parameters<Database['transaction']>[0]>[0];
