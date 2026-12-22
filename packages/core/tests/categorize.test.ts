import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createClient } from '@libsql/client';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { openAiClassifier, type Classifier } from '@finanzas/core/ai/client';
import { openDb, type Database } from '@finanzas/core/db/node';
import * as s from '@finanzas/core/db/schema';
import { isPersonTransfer, merchantKey } from '@finanzas/core/domain/merchant';
import { categorize } from '@finanzas/core/features/categorize';
import { updateEntry } from '@finanzas/core/features/entries';
import { groupImportedInstallments } from '@finanzas/core/features/installments';

const files: string[] = [];
let db: Database;
let account: number;
let food: number;
let market: number;

beforeEach(async () => {
  const file = join(tmpdir(), `finanzas-${randomUUID()}.db`);
  files.push(file);
  db = await openDb(`file:${file}`);
  const [row] = await db.insert(s.accounts).values({ name: 'Conta', kind: 'account' }).returning();
  account = row!.id;
  const categories = await db.select().from(s.categories);
  food = categories.find((c) => c.name === 'Alimentação')!.id;
  market = categories.find((c) => c.name === 'Mercado')!.id;
});
afterAll(() => files.forEach((f) => { try { rmSync(f); } catch {} }));

const add = async (description: string, extra: Partial<typeof s.entries.$inferInsert> = {}) => {
  const [row] = await db
    .insert(s.entries)
    .values({ type: 'expense', description, amountCents: 1000, date: '2027-01-10', accountId: account, paid: true, source: 'bank', ...extra })
    .returning();
  return row!.id;
};
const get = async (id: number) => (await db.select().from(s.entries).where(eq(s.entries.id, id)))[0]!;

/** IA de mentira que anota o que foi perguntado. */
const fake = (answer: (key: string) => number | null) => {
  const asked: string[][] = [];
  const classify: Classifier = async (items) => {
    asked.push(items.map((i) => i.key));
    return items.map((i) => answer(i.key));
  };
  return { asked, classify };
};

describe('descrições', () => {
  it('ignora parcela, data, número e prefixo de maquininha', () => {
    expect(merchantKey('PAG*Padaria São João 12/01 000123')).toBe('padaria sao joao');
    expect(merchantKey('Loja Exemplo PARCELA 2/10')).toBe('loja exemplo');
    expect(merchantKey('PIX ENVIADO 123456')).toBe('');
    expect(isPersonTransfer('Pix enviado Fulano')).toBe(true);
  });
});

describe('aprendizado', () => {
  it('aprende com a sua correção para os novos, sem trocar o que já tinha categoria', async () => {
    const first = await add('Padaria Trigo 01/01');
    const second = await add('PADARIA TRIGO 05/01');
    const { classify, asked } = fake(() => market);
    expect(await categorize(db, [account], classify)).toMatchObject({ ai: 2 });
    expect(asked).toEqual([['padaria trigo']]);

    await updateEntry(db, first, { categoryId: food });
    const third = await add('Padaria Trigo 09/01');
    expect(await categorize(db, [account], classify)).toMatchObject({ history: 1, ai: 0 });
    expect((await get(third)).categoryId).toBe(food);
    expect((await get(second)).categoryId).toBe(market);
    expect((await get(first)).categorySource).toBe('user');
    expect(asked).toHaveLength(1);
  });

  it('respeita "Sem categoria" escolhido por você e não manda PIX para a IA', async () => {
    const cleared = await add('Cinema Lua', { categoryId: food });
    await updateEntry(db, cleared, { categoryId: null });
    const pix = await add('PIX enviado Fulano de Tal');
    const { classify, asked } = fake(() => market);
    await categorize(db, [account], classify);
    expect((await get(cleared)).categoryId).toBeNull();
    expect((await get(pix)).categoryId).toBeNull();
    expect(asked).toEqual([]);
  });

  it('não pergunta duas vezes, nem quando a IA não sabe', async () => {
    await add('Coisa Misteriosa');
    const { classify, asked } = fake(() => null);
    await categorize(db, [account], classify);
    expect(await categorize(db, [account], classify)).toMatchObject({ pending: 1 });
    expect(asked).toHaveLength(1);
  });

  it('falha da IA não perde nada e tenta de novo depois', async () => {
    const id = await add('Mercado Azul');
    const failed = await categorize(db, [account], async () => { throw new Error('fora do ar'); });
    expect(failed.warning).toContain('fora do ar');
    await categorize(db, [account], fake(() => market).classify);
    expect((await get(id)).categoryId).toBe(market);
  });
});

describe('cliente compatível com OpenAI', () => {
  const items = [{ key: 'a', type: 'expense' as const }, { key: 'b', type: 'expense' as const }];
  const categories = [{ id: 1, type: 'expense' as const, name: 'X', examples: [] }];
  const reply = (content: string, status = 200) =>
    new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status });

  it('repete sem response_format no 400 e descarta id inválido', async () => {
    const bodies: string[] = [];
    const request = (async (_: string, init: RequestInit) => {
      bodies.push(String(init.body));
      return bodies.length === 1 ? reply('', 400) : reply('```json\n{"1": 1, "2": 99}\n```');
    }) as unknown as typeof fetch;
    const classify = openAiClassifier({ baseUrl: 'http://x/v1/', model: 'm' }, request);
    expect(await classify(items, categories)).toEqual([1, null]);
    expect(bodies[1]).not.toContain('response_format');
  });

  it('resposta sem JSON vira erro', async () => {
    const classify = openAiClassifier({ baseUrl: 'http://x', model: 'm' }, (async () => reply('não sei')) as unknown as typeof fetch);
    await expect(classify(items, categories)).rejects.toThrow('JSON');
  });
});

describe('parcelas importadas', () => {
  const part = (number: number, extra: Partial<typeof s.entries.$inferInsert> = {}) =>
    add(`Loja Sol ${number}/3`, { installmentNumber: number, installmentTotal: 3, ...extra });

  it('junta a mesma compra, separa compras iguais e edita em conjunto', async () => {
    const a = [await part(1), await part(2), await part(3)]; // todas na data da compra
    const b = await part(1);
    const monthly = [
      await part(1, { date: '2027-02-05', amountCents: 5000 }),
      await part(2, { date: '2027-03-05', amountCents: 5000 }),
    ];
    await groupImportedInstallments(db, [account]);
    const groups = async (ids: number[]) => new Set(await Promise.all(ids.map(async (id) => (await get(id)).groupId)));
    expect((await groups(a)).size).toBe(1);
    expect((await groups(monthly)).size).toBe(1);
    expect((await groups([a[0]!, b, monthly[0]!])).size).toBe(3);

    await updateEntry(db, a[1]!, { categoryId: food, amountCents: 1200 }, 'following');
    expect((await get(a[0]!)).categoryId).toBeNull();
    expect((await get(a[2]!)).categoryId).toBe(food);
    expect((await get(a[1]!)).amountCents).toBe(1200);
    expect((await get(a[2]!)).amountCents).toBe(1000);
    await updateEntry(db, a[1]!, { categoryId: market }, 'all');
    expect((await get(a[0]!)).categoryId).toBe(market);
  });
});

it('a migration marca como suas as categorias que já existiam', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mig-'));
  cpSync('packages/core/drizzle', dir, { recursive: true });
  const journal = join(dir, 'meta', '_journal.json');
  const data = JSON.parse(readFileSync(journal, 'utf8'));
  data.entries = data.entries.slice(0, 3);
  writeFileSync(journal, JSON.stringify(data));
  const url = `file:${join(dir, 'old.db').replaceAll('\\', '/')}`;
  const client = createClient({ url });
  await migrate(drizzle(client), { migrationsFolder: dir });
  await client.execute("insert into accounts (name, kind) values ('C', 'account')");
  await client.execute("insert into categories (name, type) values ('M', 'expense')");
  await client.execute("insert into entries (type, description, amount_cents, date, account_id, category_id) values ('expense','a',1,'2027-01-01',1,1), ('expense','b',1,'2027-01-01',1,null)");
  client.close();
  const upgraded = await openDb(url);
  const rows = await upgraded.select().from(s.entries).orderBy(s.entries.id);
  expect(rows.map((r) => r.categorySource)).toEqual(['user', null]);
});
