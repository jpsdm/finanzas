import { eq } from 'drizzle-orm';
import type { AnySQLiteColumn, AnySQLiteTable } from 'drizzle-orm/sqlite-core';
import { naturalId, newId } from '../domain/id';
import type { Db } from './types';

/** O id da chave natural; se outra linha já o usa (ex.: tag renomeada), um novo. */
export async function idFor(db: Db, table: AnySQLiteTable & { id: AnySQLiteColumn }, ...key: (string | number)[]) {
  const id = naturalId(...key);
  const taken = await db.select({ id: table.id }).from(table).where(eq(table.id, id));
  return taken.length ? newId() : id;
}
