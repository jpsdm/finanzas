import Link from 'next/link';
import { CirclePlus, Pencil } from 'lucide-react';
import { archiveCategory } from '@/app/actions';
import { getView, type Search } from '@/features/view';
import * as s from '@finanzas/core/db/schema';
import { CategoryForm } from '@/ui/category-form';
import { DeleteCategory } from '@/ui/delete-category';
import { ActionButton, Dialog } from '@/ui/forms';
import { CategoryIcon } from '@/ui/icons';
import { Page, PageHead } from '@/ui/parts';

export default async function Categories({ searchParams }: { searchParams: Search }) {
  const { db, ledger, params } = await getView(searchParams);
  const rules = await db.select({ categoryId: s.recurrences.categoryId }).from(s.recurrences);
  const usage = (id: number) => {
    const ids = new Set([id, ...ledger.categories.filter((c) => c.parentId === id).map((c) => c.id)]);
    const has = (x: { categoryId: number | null }) => x.categoryId !== null && ids.has(x.categoryId);
    return { entries: ledger.entries.filter(has).length, recurrences: rules.filter(has).length, subcategories: ids.size - 1 };
  };
  const type = params.aba === 'receitas' ? 'income' : 'expense';
  const showArchived = params.arquivadas === '1';
  const all = ledger.categories.filter((c) => c.type === type).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  const shown = all.filter((c) => c.archived === showArchived);
  const archived = all.filter((c) => c.archived).length;
  const roots = shown.filter((c) => !c.parentId || !shown.some((x) => x.id === c.parentId));
  const base = type === 'income' ? '/categorias?aba=receitas' : '/categorias?aba=despesas';

  const row = (c: (typeof all)[number], child = false) => (
    <div key={c.id} className={`flex items-center gap-3 border-b border-line py-2.5 text-sm ${child ? 'pl-12' : ''}`}>
      <CategoryIcon name={c.name} icon={c.icon} color={c.color} size={child ? 28 : 36} />
      <span className="min-w-0 flex-1 truncate font-medium">{c.name}</span>
      <Dialog title="Editar categoria" className="cursor-pointer p-1 text-muted hover:text-ink" label={<Pencil size={15} />}>
        <CategoryForm type={type} category={c} />
      </Dialog>
      <ActionButton action={archiveCategory} fields={{ id: c.id, archived: c.archived ? '0' : '1' }}>
        {c.archived ? 'reativar' : 'arquivar'}
      </ActionButton>
      {!c.system && <DeleteCategory id={c.id} name={c.name} {...usage(c.id)} />}
      {!child && !c.archived && (
        <Dialog title={`Subcategoria de ${c.name}`} className="btn-link whitespace-nowrap" label="+ sub-categoria">
          <CategoryForm type={type} parentId={c.id} />
        </Dialog>
      )}
    </div>
  );

  return (
    <Page>
      <PageHead title="Categorias">
        <Dialog
          title="Nova categoria"
          className="btn-soft"
          label={
            <>
              <CirclePlus size={16} /> Categoria de {type === 'income' ? 'receita' : 'despesa'}
            </>
          }
        >
          <CategoryForm type={type} />
        </Dialog>
      </PageHead>
      <div className="px-6 py-4">
        <div className="grid grid-cols-2 border-b border-line text-center">
          <Link href="/categorias" className={type === 'expense' ? 'tab-on' : 'tab'}>Despesas</Link>
          <Link href="/categorias?aba=receitas" className={type === 'income' ? 'tab-on' : 'tab'}>Receitas</Link>
        </div>
        <p className="py-3 text-xs text-muted">
          {showArchived ? (
            <Link href={base} className="underline">voltar para as ativas</Link>
          ) : (
            archived > 0 && <Link href={`${base}&arquivadas=1`} className="underline">{archived} categorias arquivadas</Link>
          )}
        </p>
        {roots.map((c) => (
          <div key={c.id}>
            {row(c)}
            {shown.filter((x) => x.parentId === c.id).map((x) => row(x, true))}
          </div>
        ))}
      </div>
    </Page>
  );
}
