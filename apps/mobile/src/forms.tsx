/** Os formulários de cadastro, sobre as mesmas ações da web. */
import { categoryNamer } from '@finanzas/core/features/categories';
import * as manage from '@finanzas/core/features/manage';
import type { Ledger } from '@finanzas/core/features/reports';
import type { Database } from '@finanzas/core/db/types';
import { CategoryIcon, ICON_KEYS } from './category-icon';
import { centsText, money, type FormSpec, type Values } from './form-screen';
import type { Data } from './ledger';

export const COLORS = ['#4f9cf9', '#7c5cd6', '#d6336c', '#f97d5b', '#eab308', '#43b466', '#22c3a6', '#38bdf8', '#3b5bdb', '#e03131'];
const COLOR_NAMES = ['Azul', 'Roxo', 'Rosa', 'Laranja', 'Amarelo', 'Verde', 'Turquesa', 'Céu', 'Anil', 'Vermelho'];

const colorOptions = (current?: string) => {
  const all = current && !COLORS.includes(current) ? [...COLORS, current] : COLORS;
  return { all, options: all.map((c, i) => ({ id: i, name: COLOR_NAMES[i] ?? 'Atual', icon: <CategoryIcon color={c} /> })) };
};

export function accountForm(db: Database, kind: 'account' | 'card', account?: Ledger['accounts'][number]): FormSpec {
  const card = kind === 'card';
  const colors = colorOptions(account?.color);
  return {
    title: account ? account.name : card ? 'Novo cartão' : 'Nova conta',
    initial: {
      name: account?.name ?? '',
      color: Math.max(0, colors.all.indexOf(account?.color ?? '')),
      opening: centsText(account?.openingBalanceCents),
      closingDay: String(account?.closingDay ?? ''),
      dueDay: String(account?.dueDay ?? ''),
      limit: centsText(account?.limitCents),
    },
    fields: [
      { key: 'name', label: 'Nome', type: 'text' },
      { key: 'color', label: 'Cor', type: 'select', options: colors.options },
      ...(card
        ? ([
            { key: 'closingDay', label: 'Dia do fechamento', type: 'number' },
            { key: 'dueDay', label: 'Dia do vencimento', type: 'number' },
            { key: 'limit', label: 'Limite', type: 'money' },
          ] as const)
        : ([{ key: 'opening', label: 'Saldo inicial', type: 'money' }] as const)),
    ],
    save: (v: Values) =>
      manage.saveAccount(db, {
        id: account?.id,
        kind,
        name: String(v.name),
        color: colors.all[Number(v.color)],
        openingBalanceCents: money(v.opening),
        closingDay: Number(v.closingDay),
        dueDay: Number(v.dueDay),
        limitCents: money(v.limit),
      }),
    extra: account && [{ title: account.archived ? 'Reativar' : 'Arquivar', run: () => manage.archiveAccount(db, account.id, !account.archived) }],
  };
}

export function categoryForm(data: Data, category?: Ledger['categories'][number]): FormSpec {
  const colors = colorOptions(category?.color);
  const name = categoryNamer(data.ledger.categories);
  const parents = data.ledger.categories.filter((c) => !c.parentId && !c.archived && !c.system && c.id !== category?.id);
  const icons = ['', ...ICON_KEYS];
  const family = category ? [category.id, ...data.ledger.categories.filter((c) => c.parentId === category.id).map((c) => c.id)] : [];
  const used = data.ledger.entries.filter((e) => e.categoryId !== null && family.includes(e.categoryId)).length;
  const remove = (mode: 'keep' | 'delete') => () => manage.deleteCategory(data.db, category!.id, mode);
  return {
    title: category ? category.name : 'Nova categoria',
    initial: {
      name: category?.name ?? '',
      type: category?.type === 'income' ? 1 : 0,
      parent: category?.parentId ?? 0,
      color: Math.max(0, colors.all.indexOf(category?.color ?? '')),
      icon: Math.max(0, icons.indexOf(category?.icon ?? '')),
    },
    fields: [
      { key: 'name', label: 'Nome', type: 'text' },
      { key: 'type', label: 'Tipo', type: 'select', options: [{ id: 0, name: 'Despesa' }, { id: 1, name: 'Receita' }] },
      { key: 'parent', label: 'Dentro de', type: 'select', options: [{ id: 0, name: 'Nenhuma' }, ...parents.map((p) => ({ id: p.id, name: name(p) }))] },
      { key: 'color', label: 'Cor', type: 'select', options: colors.options },
      { key: 'icon', label: 'Ícone', type: 'select', options: icons.map((k, i) => ({ id: i, name: k || 'Pelo nome', icon: <CategoryIcon icon={k || null} name="" /> })) },
    ],
    save: (v: Values) =>
      manage.saveCategory(data.db, {
        id: category?.id,
        name: String(v.name),
        type: v.type === 1 ? 'income' : 'expense',
        parentId: Number(v.parent) || null,
        color: colors.all[Number(v.color)],
        icon: icons[Number(v.icon)] || null,
      }),
    extra: category && [
      { title: category.archived ? 'Reativar' : 'Arquivar', run: () => manage.archiveCategory(data.db, category.id, !category.archived) },
      {
        title: 'Excluir categoria',
        danger: true,
        confirm: `${used === 1 ? 'Há 1 lançamento nela.' : `Há ${used} lançamentos nela.`}${family.length > 1 ? ' As subcategorias vão junto.' : ''} Apagar tudo (inclusive contas fixas) muda os saldos e não dá para desfazer.`,
        choices: [
          { title: 'Manter, sem categoria', run: remove('keep') },
          { title: 'Apagar tudo', run: remove('delete') },
        ],
      },
    ],
  };
}

export const tagForm = (db: Database): FormSpec => ({
  title: 'Nova tag',
  fields: [{ key: 'name', label: 'Nome', type: 'text' }],
  save: (v: Values) => manage.createTag(db, String(v.name ?? '')),
});
