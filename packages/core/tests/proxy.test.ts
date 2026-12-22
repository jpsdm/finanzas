import { describe, expect, it } from 'vitest';
import * as s from '@finanzas/core/db/schema';
import { openDb } from './support/proxy-node';

const tag = (name: string) => ({ name });

describe('driver do celular', () => {
  it('desfaz a transação que falha depois de um await', async () => {
    const db = await openDb('file::memory:');
    await expect(
      db.transaction(async (tx) => {
        await tx.insert(s.tags).values(tag('viagem'));
        await new Promise((done) => setTimeout(done, 5));
        throw new Error('falhou');
      }),
    ).rejects.toThrow('falhou');
    expect(await db.select().from(s.tags)).toEqual([]);
  });
  it('consulta de fora espera a transação e não é desfeita junto', async () => {
    const db = await openDb('file::memory:');
    const failing = db.transaction(async (tx) => {
      await tx.insert(s.tags).values(tag('dentro'));
      await new Promise((done) => setTimeout(done, 20));
      throw new Error('falhou');
    });
    const outside = db.insert(s.tags).values(tag('fora')).then(() => 'gravado');
    await expect(failing).rejects.toThrow();
    expect(await outside).toBe('gravado');
    expect((await db.select().from(s.tags)).map((t) => t.name)).toEqual(['fora']);
  });
});
