import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { openDb, type Database } from '@finanzas/core/db/node';
import * as s from '@finanzas/core/db/schema';
import { accounts, addEntry, editEntry, fromVoice, listEntries, overview, totalBalance } from '@finanzas/core/features/agent';

const files: string[] = [];
let db: Database;
beforeEach(async () => {
  const file = join(tmpdir(), `finanzas-${randomUUID()}.db`);
  files.push(file);
  db = await openDb(`file:${file}`);
  await db.insert(s.accounts).values([
    { name: 'Banco Azul', kind: 'account', openingBalanceCents: 100000 },
    { name: 'Banco Verde', kind: 'account' },
  ]);
});
afterAll(() => files.forEach((f) => { try { rmSync(f); } catch {} }));

describe('assistente', () => {
  it('lança por nomes e em reais, criando tags e dividindo', async () => {
    await addEntry(db, {
      type: 'expense', description: 'Ingressos', amount: 150, account: 'azul', category: 'lazer', date: '2027-01-10',
      tags: ['Passeio'], splitWith: [{ name: 'Ana' }, { name: 'Bia' }], paid: true,
    });
    const { entries } = await listEntries(db, { from: '2027-01-01', to: '2027-01-31' });
    expect(entries[0]).toMatchObject({ amount: 150, account: 'Banco Azul', category: 'Lazer', tags: ['Passeio'] });
    expect(entries[0]!.splitWith.map((x) => x.amount)).toEqual([50, 50]);
    const month = await overview(db, '2027-01');
    expect(month.expense).toBe(50);
    expect(month.owedToYou).toHaveLength(2);
    expect(await totalBalance(db)).toBe(850);
  });

  it('nome ambíguo ou conta faltando é erro, não palpite', async () => {
    const entry = { type: 'expense' as const, description: 'Pão', amount: 5 };
    await expect(addEntry(db, { ...entry, account: 'banco' })).rejects.toThrow('mais de um');
    await expect(addEntry(db, entry)).rejects.toThrow('Diga a conta');
    await expect(addEntry(db, { ...entry, account: 'Azul', category: 'inexistente' })).rejects.toThrow('Não achei');
    await expect(addEntry(db, { ...entry, account: 'Azul', amount: -1 })).rejects.toThrow('maior que zero');
  });

  it('sem ninguém para perguntar (Siri), escolhe uma conta e não perde o lançamento', async () => {
    const saved = await addEntry(db, { type: 'expense', description: 'Pão', amount: 5, category: 'inexistente' }, { guess: true });
    expect(saved.account).toBe('Banco Azul');
    expect(saved.ids).toHaveLength(1);
  });

  it('o que a Siri anotou leva a data do pedido; pedido sem sentido é descartado', async () => {
    const at = Date.parse('2027-01-09T01:30:00Z'); // ainda dia 8 em São Paulo
    expect(fromVoice('expense', { description: 'Pão', amount: 5.5, account: '' }, at)).toEqual({
      type: 'expense', description: 'Pão', amount: 5.5, account: undefined, category: undefined, date: '2027-01-08',
    });
    expect(fromVoice('expense', { description: ' ', amount: 5 }, at)).toBeNull();
    expect(fromVoice('income', { description: 'x', amount: '5' }, at)).toBeNull();
    expect(fromVoice('outra', { description: 'x', amount: 5 }, at)).toBeNull();
    const saved = await addEntry(db, { type: 'expense', description: 'Pão', amount: 5, account: 'cofrinho' }, { guess: true });
    expect(saved.account).toBe('Banco Azul');
  });

  it('edita só o que foi pedido', async () => {
    const { ids } = await addEntry(db, { type: 'expense', description: 'Luz', amount: 80, account: 'Verde', category: 'Casa', date: '2027-01-05' });
    await editEntry(db, ids[0]!, { paid: true });
    const [entry] = (await listEntries(db, { from: '2027-01-01', to: '2027-01-31' })).entries;
    expect(entry).toMatchObject({ paid: true, description: 'Luz', amount: 80, category: 'Casa', account: 'Banco Verde' });
    expect((await accounts(db)).find((a) => a.name === 'Banco Verde')).toMatchObject({ balance: -80 });
  });
});
