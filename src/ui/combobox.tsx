'use client';

import { useId, useState, type ReactNode } from 'react';
import { ChevronDown, Plus, LoaderCircle } from 'lucide-react';

export type Option = { value: number | string; label: string; icon?: ReactNode };

/** Seletor com busca e ícones. O valor vai no formulário por um input oculto. */
export function Combobox({
  name,
  label,
  options,
  value,
  onChange,
  placeholder,
  onCreate,
  busy,
}: {
  name: string;
  label: string;
  options: Option[];
  value: number | string;
  onChange: (value: number | string) => void;
  placeholder: string;
  /** oferece criar o que foi buscado e não existe */
  onCreate?: (name: string) => void;
  /** criando o que foi pedido */
  busy?: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const selected = options.find((o) => o.value === value);
  const plain = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  const list = options.filter((o) => plain(o.label).includes(plain(query)));
  const typed = query.trim();
  const creatable = onCreate && typed && !options.some((o) => plain(o.label) === plain(typed)) ? typed : '';
  // o "Criar" é o último item, depois dos encontrados
  const count = list.length + (creatable ? 1 : 0);
  const create = () => {
    onCreate?.(creatable);
    setOpen(false);
  };
  const show = () => {
    setOpen(true);
    setQuery('');
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
  };
  const pick = (option?: Option) => {
    if (option) onChange(option.value);
    setOpen(false);
  };

  return (
    <div className="label relative" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <span id={`${id}-label`}>{label}</span>
      <input type="hidden" name={name} value={value} />
      <div className="field flex items-center gap-2 !px-3 focus-within:border-accent">
        {!open && selected?.icon}
        <input
          role="combobox"
          disabled={busy}
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-labelledby={`${id}-label`}
          className="min-w-0 flex-1 cursor-pointer bg-transparent text-sm outline-none placeholder:text-muted"
          placeholder={selected?.label ?? placeholder}
          value={open ? query : (selected?.label ?? '')}
          onClick={() => !open && show()}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              if (!open) return show();
              const step = e.key === 'ArrowDown' ? 1 : -1;
              setActive((active + step + count) % Math.max(1, count));
            } else if (e.key === 'Enter' && open) {
              e.preventDefault();
              if (creatable && active === list.length) create();
              else pick(list[active]);
            } else if (e.key === 'Escape' && open) {
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
            }
          }}
        />
        {busy ? <LoaderCircle size={16} aria-label="Criando" className="shrink-0 animate-spin text-muted" /> : <ChevronDown size={16} className="shrink-0 text-muted" />}
      </div>
      {open && (
        <ul id={`${id}-list`} role="listbox" className="menu top-full mt-1 max-h-56 w-max max-w-64 min-w-full overflow-y-auto [.label:last-child_&]:right-0">
          {list.map((o, i) => (
            <li key={o.value} role="option" aria-selected={o.value === value}>
              <button
                type="button"
                tabIndex={-1}
                ref={i === active ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
                className={`menu-item ${i === active ? 'bg-raised !text-ink' : ''}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(o)}
              >
                {o.icon}
                <span className="truncate">{o.label}</span>
              </button>
            </li>
          ))}
          {creatable && (
            <li role="option" aria-selected={false}>
              <button
                type="button"
                tabIndex={-1}
                ref={active === list.length ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
                className={`menu-item ${active === list.length ? 'bg-raised !text-ink' : ''}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={create}
              >
                <Plus size={16} className="shrink-0" />
                <span className="truncate">Criar “{creatable}”</span>
              </button>
            </li>
          )}
          {!count && <li className="px-3 py-2 text-sm text-muted">Nada encontrado</li>}        </ul>
      )}
    </div>
  );
}
