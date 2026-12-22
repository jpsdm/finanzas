'use client';

import { useState } from 'react';
import { Check, Plus, Search } from 'lucide-react';
import { doSetCategory } from '@/app/actions';
import type { FormOptions } from '@/features/view';
import { Dialog, Form } from './forms';
import { CategoryIcon } from './icons';

type Props = {
  entryId: number;
  current: number | null;
  /** já filtradas pelo tipo do lançamento */
  categories: FormOptions['categories'];
  /** parcela ou conta fixa: dá para aplicar nas outras */
  series: boolean;
};

const plain = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

function Choices({ entryId, current, categories, series }: Props) {
  const [query, setQuery] = useState('');
  const all = [...categories, { id: 0, name: 'Sem categoria', icon: null, color: undefined }];
  const list = all.filter((c) => plain(c.name).includes(plain(query)));
  const name = query.trim();
  const isNew = name !== '' && !all.some((c) => plain(c.name) === plain(name));
  return (
    <Form action={doSetCategory} className="flex flex-col gap-3">
      <input type="hidden" name="entryId" value={entryId} />
      <span className="field flex items-center gap-2 focus-within:border-accent">
        <Search size={16} className="text-muted" />
        <input
          aria-label="Buscar categoria"
          placeholder="Buscar categoria"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          // Enter sem nada digitado não deve escolher a primeira da lista
          onKeyDown={(e) => e.key === 'Enter' && !query && e.preventDefault()}
          className="min-w-0 flex-1 bg-transparent outline-none"
        />
      </span>
      {series && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
          {[
            ['one', 'Só esta'],
            ['following', 'Esta e as próximas'],
            ['all', 'Todas'],
          ].map(([value, label]) => (
            <label key={value} className="flex cursor-pointer items-center gap-1.5">
              <input type="radio" name="scope" value={value} defaultChecked={value === 'one'} />
              {label}
            </label>
          ))}
        </div>
      )}
      <ul className="flex max-h-[min(20rem,50vh)] flex-col gap-1 overflow-y-auto">
        {list.map((c) => (
          <li key={c.id}>
            <button name="categoryId" value={c.id} className={`menu-item w-full ${c.id === (current ?? 0) ? 'bg-accent-soft' : ''}`}>
              <CategoryIcon name={c.id ? c.name : undefined} icon={c.icon} color={c.color} size={26} />
              <span className="min-w-0 flex-1 truncate text-left">{c.name}</span>
              {c.id === (current ?? 0) && <Check size={15} className="text-good" />}
            </button>
          </li>
        ))}
        {isNew && (
          <li>
            <button name="newCategory" value={name} className="menu-item w-full">
              <span className="flex size-[26px] shrink-0 items-center justify-center rounded-full border border-dashed border-line">
                <Plus size={14} />
              </span>
              <span className="min-w-0 flex-1 truncate text-left">Criar categoria “{name}”</span>
            </button>
          </li>
        )}
      </ul>
    </Form>
  );
}

/** O ícone da categoria na lista, que abre a troca sem passar pela edição completa. */
export function CategoryPicker({ tip, ...props }: Props & { tip: string }) {
  const category = props.categories.find((c) => c.id === props.current);
  return (
    <Dialog
      title="Alterar categoria"
      className="shrink-0 cursor-pointer rounded-full hover:ring-2 hover:ring-accent"
      label={<CategoryIcon name={category?.name} icon={category?.icon} color={category?.color} tip={tip} />}
    >
      <Choices {...props} />
    </Dialog>
  );
}
