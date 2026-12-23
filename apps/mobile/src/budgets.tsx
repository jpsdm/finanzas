/** Definir, copiar e pedir à IA os limites do mês. */
import { expectedIncome, suggestPlan } from '@finanzas/core/features/advisor';
import { setBudget } from '@finanzas/core/features/reports';
import { today } from '@finanzas/core/domain/dates';
import { formatBRL } from '@finanzas/core/domain/money';
import { centsText, money, type FormSpec, type Values } from './form-screen';
import type { Data } from './ledger';
import { categoryOptions } from './pickers';
import { chat } from './secrets';

export const limitForm = (data: Data, month: string, categoryId = 0, cents = 0): FormSpec => ({
  title: cents ? 'Editar limite' : 'Novo limite',
  initial: { category: categoryId, value: centsText(cents) },
  fields: [
    {
      key: 'category',
      label: 'Categoria',
      type: 'select',
      // limite é da categoria principal; as subcategorias somam nela
      options: categoryOptions(data, 'expense').filter((o) => !data.ledger.categoryById.get(o.id)?.parentId),
    },
    { key: 'value', label: 'Limite do mês', type: 'money' },
  ],
  save: async (v: Values) => {
    if (!v.category) throw new Error('Escolha a categoria');
    await setBudget(data.db, Number(v.category), month, money(v.value));
  },
  extra: cents ? [{ title: 'Remover limite', danger: true, run: () => setBudget(data.db, categoryId, month, 0) }] : undefined,
});

/** Primeiro a meta; `onPlan` recebe a proposta para você ajustar e aplicar. */
export const goalForm = (data: Data, month: string, onPlan: (next: FormSpec) => void): FormSpec => {
  let proposal: FormSpec | undefined;
  return {
    title: 'Sugerir limites',
    note: 'A IA recebe só os totais por categoria.',
    submit: 'Sugerir',
    initial: { basis: 0, unit: 1, amount: '10' },
    fields: [
      { key: 'basis', label: 'Economizar em relação a', type: 'select', options: [{ id: 0, name: 'Gastos do mês passado' }, { id: 1, name: 'Renda do mês' }] },
      { key: 'unit', label: 'Meta em', type: 'select', options: [{ id: 0, name: 'Reais' }, { id: 1, name: 'Percentual' }] },
      { key: 'amount', label: 'Quanto (R$ ou %)', type: 'number' },
      { key: 'note', label: 'Objetivo (opcional)', type: 'text' },
    ],
    save: async (v: Values) => {
      const ask = await chat();
      if (!ask) throw new Error('Informe a chave da IA em Ajustes');
      const unit = v.unit === 0 ? 'value' : 'percent';
      const amount = Number(String(v.amount).replace(/\D/g, ''));
      const plan = await suggestPlan(
        data.db,
        data.ledger,
        {
          month,
          today: today(),
          goal: { basis: v.basis === 1 ? 'income' : 'spending', unit, amount: unit === 'value' ? amount * 100 : amount },
          incomeCents: await expectedIncome(data.db, data.ledger, month, today()),
          note: String(v.note ?? ''),
        },
        ask,
      );
      const items = plan.categories.filter((c) => c.id);
      proposal = {
        title: 'Proposta',
        note: [plan.summary, `Total ${formatBRL(plan.totalCents)}, economia de ${formatBRL(plan.savingCents)}.`, ...plan.tips].filter(Boolean).join('\n\n'),
        submit: 'Aplicar limites',
        initial: Object.fromEntries(items.map((c) => [String(c.id), centsText(c.limitCents)])),
        fields: items.map((c) => ({ key: String(c.id), label: c.reason ? `${c.name}: ${c.reason}` : c.name, type: 'money' as const })),
        save: async (values: Values) => {
          await data.db.transaction(async (tx) => {
            for (const c of items) await setBudget(tx, c.id, month, money(values[String(c.id)]));
          });
        },
      };
    },
    then: () => proposal && onPlan(proposal),
  };
};
