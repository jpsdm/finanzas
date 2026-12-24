import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import * as agent from '@finanzas/core/features/agent';
import { findOrCreateCategory } from '@finanzas/core/features/categories';
import { peopleList } from '@finanzas/core/features/reports';
import { createTag } from '@finanzas/core/features/manage';
import { classifierFromEnv } from '@finanzas/core/ai/client';
import { getDb, type Database } from '@/db/client';
import pkg from '../../package.json';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'AAAA-MM-DD');
const money = z.number().positive().describe('Em reais, por exemplo 49.9');
const account = z.string().describe('Nome da conta ou do cartão; veja listar_contas');
const tags = z.array(z.string()).describe('Nomes das tags; as que não existem são criadas');
const splitWith = z
  .array(z.object({ name: z.string(), amount: z.number().positive().optional().describe('Sem valor, divide igualmente') }))
  .describe('Quem vai reembolsar você. A sua parte é o que sobra');

const spend = {
  descricao: z.string().min(1),
  valor: money,
  data: date.optional().describe('Padrão: hoje'),
  conta: account.optional().describe('Obrigatório quando há mais de uma conta'),
  categoria: z.string().optional().describe('Nome existente; sem ela, o app sugere pelo histórico'),
  pago: z.boolean().optional(),
  tags: tags.optional(),
  parcelas: z.number().int().min(2).max(120).optional(),
  repetir: z.enum(['semanal', 'mensal', 'anual']).optional().describe('Conta fixa'),
  observacao: z.string().optional(),
};
const REPEAT = { semanal: 'weekly', mensal: 'monthly', anual: 'yearly' } as const;
type Spend = z.infer<z.ZodObject<typeof spend>>;

const fromSpend = (v: Spend) => ({
  description: v.descricao,
  amount: v.valor,
  date: v.data,
  account: v.conta,
  category: v.categoria,
  paid: v.pago,
  tags: v.tags,
  installments: v.parcelas,
  repeat: v.repetir && REPEAT[v.repetir],
  notes: v.observacao,
});

/** Erro volta como texto para o agente se corrigir, em vez de derrubar a chamada. */
async function answer(task: (db: Database) => Promise<unknown>) {
  try {
    const result = await task(await getDb());
    return { content: [{ type: 'text' as const, text: JSON.stringify(result ?? { ok: true }) }] };
  } catch (error) {
    return { content: [{ type: 'text' as const, text: (error as Error).message }], isError: true };
  }
}

function build() {
  const server = new McpServer({ name: 'finanzas', version: pkg.version });
  const read = { readOnlyHint: true };

  server.registerTool('resumo_do_mes', { description: 'Receitas, despesas, saldo, gastos por categoria, limites, faturas, contas a pagar e reembolsos a receber', inputSchema: z.object({ mes: z.string().regex(/^\d{4}-\d{2}$/).optional() }), annotations: read }, ({ mes }) =>
    answer((db) => agent.overview(db, mes)),
  );
  server.registerTool('listar_lancamentos', {
    description: 'Lançamentos de um período (padrão: mês atual), do mais novo ao mais antigo',
    inputSchema: z.object({
      de: date.optional(),
      ate: date.optional(),
      tipo: z.enum(['despesa', 'receita', 'transferencia']).optional(),
      conta: z.string().optional(),
      categoria: z.string().optional(),
      tag: z.string().optional(),
      busca: z.string().optional(),
      so_em_aberto: z.boolean().optional(),
      limite: z.number().int().min(1).max(200).optional(),
    }),
    annotations: read,
  }, (v) =>
    answer((db) =>
      agent.listEntries(db, {
        from: v.de,
        to: v.ate,
        type: v.tipo && ({ despesa: 'expense', receita: 'income', transferencia: 'transfer' } as const)[v.tipo],
        account: v.conta,
        category: v.categoria,
        tag: v.tag,
        search: v.busca,
        unpaid: v.so_em_aberto,
        limit: v.limite,
      }),
    ),
  );
  server.registerTool('listar_contas', { description: 'Contas com saldo e cartões com limite disponível', inputSchema: z.object({}), annotations: read }, () => answer(agent.accounts));
  server.registerTool('listar_categorias', { description: 'Categorias de despesa e de receita', inputSchema: z.object({}), annotations: read }, () => answer(agent.categories));
  server.registerTool('listar_tags', { description: 'Tags cadastradas', inputSchema: z.object({}), annotations: read }, () => answer(agent.tagNames));
  server.registerTool('listar_pessoas', { description: 'Quem costuma dividir despesas com você', inputSchema: z.object({}), annotations: read }, () =>
    answer(async (db) => (await peopleList(db)).filter((p) => !p.hidden).map((p) => p.name)),
  );

  server.registerTool('criar_despesa', { description: 'Lança uma despesa, com divisão, parcelas ou repetição. Nasce em aberto', inputSchema: z.object({ ...spend, dividir_com: splitWith.optional() }) }, (v) =>
    answer((db) => agent.addEntry(db, { type: 'expense', ...fromSpend(v), splitWith: v.dividir_com }, { classify: classifierFromEnv(8000) })),
  );
  server.registerTool('criar_receita', { description: 'Lança uma receita', inputSchema: z.object(spend) }, (v) =>
    answer((db) => agent.addEntry(db, { type: 'income', ...fromSpend(v) }, { classify: classifierFromEnv(8000) })),
  );
  server.registerTool('criar_transferencia', { description: 'Transfere entre contas ou paga um cartão', inputSchema: z.object({ descricao: z.string().min(1), valor: money, de: account, para: account, data: date.optional() }) }, (v) =>
    answer((db) => agent.addEntry(db, { type: 'transfer', description: v.descricao, amount: v.valor, account: v.de, to: v.para, date: v.data, paid: true })),
  );
  server.registerTool('editar_lancamento', {
    description: 'Muda um lançamento pelo id (de listar_lancamentos): marcar como pago, categorizar, dividir, etiquetar. Só o que for informado muda',
    inputSchema: z.object({
      id: z.number().int(),
      descricao: z.string().optional(),
      valor: money.optional(),
      data: date.optional(),
      conta: account.optional(),
      categoria: z.string().optional().describe('Texto vazio tira a categoria'),
      pago: z.boolean().optional(),
      tags: tags.optional(),
      dividir_com: splitWith.optional(),
      observacao: z.string().optional(),
      alcance: z.enum(['so_este', 'este_e_os_proximos', 'todos']).optional().describe('Em parcelas e contas fixas'),
    }),
  }, (v) =>
    answer((db) =>
      agent.editEntry(db, v.id, {
        description: v.descricao,
        amount: v.valor,
        date: v.data,
        account: v.conta,
        category: v.categoria,
        paid: v.pago,
        tags: v.tags,
        splitWith: v.dividir_com,
        notes: v.observacao,
        scope: v.alcance && ({ so_este: 'one', este_e_os_proximos: 'following', todos: 'all' } as const)[v.alcance],
      }),
    ),
  );
  server.registerTool('criar_tag', { description: 'Cria uma tag (ou devolve a que já existe)', inputSchema: z.object({ nome: z.string().min(1) }) }, ({ nome }) =>
    answer(async (db) => void (await createTag(db, nome))),
  );
  server.registerTool('criar_categoria', { description: 'Cria uma categoria (ou devolve a que já existe)', inputSchema: z.object({ nome: z.string().min(1), tipo: z.enum(['despesa', 'receita']) }) }, ({ nome, tipo }) =>
    answer(async (db) => void (await findOrCreateCategory(db, nome, tipo === 'receita' ? 'income' : 'expense'))),
  );
  return server;
}

export const mcp = createMcpHandler(build);
