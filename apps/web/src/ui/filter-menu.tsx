'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';

export function FilterMenu({ label, active, items }: { label: string; active?: string; items: { href: string; label: string; icon?: ReactNode; on: boolean }[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div
      className="relative"
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}
      onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={`flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium hover:bg-raised ${active ? 'text-good' : 'text-muted'}`}
      >
        {active ?? label}
        <ChevronDown size={14} />
      </button>
      {open && (
        <div className="menu top-full left-0 mt-1 max-h-72 overflow-y-auto">
          {items.map((i) => (
            <Link key={i.href + i.label} href={i.href} className="menu-item" onClick={() => setOpen(false)}>
              {i.icon}
              <span className="flex-1">{i.label}</span>
              {i.on && <Check size={14} className="text-good" />}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export function SearchButton({ path, params, query }: { path: string; params: [string, string][]; query?: string }) {
  const [open, setOpen] = useState(Boolean(query));
  const router = useRouter();
  const pause = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(pause.current), []);
  // filtra enquanto você digita, parando um instante
  const search = (value: string) => {
    clearTimeout(pause.current);
    pause.current = setTimeout(() => {
      // o endereço na hora do disparo: um filtro clicado nesse meio tempo não se perde
      const next = new URLSearchParams(window.location.search);
      if (value.trim()) next.set('q', value.trim());
      else next.delete('q');
      router.replace(`${path}?${next}`, { scroll: false });
    }, 300);
  };
  if (!open) {
    return (
      <button type="button" aria-label="Buscar" onClick={() => setOpen(true)} className="btn-icon !size-12 !rounded-full bg-inset">
        <Search size={17} />
      </button>
    );
  }
  return (
    <form action={path} onSubmit={() => clearTimeout(pause.current)} className="flex items-center gap-2 rounded-full border border-line bg-inset px-4">
      {params.map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <Search size={16} className="text-muted" />
      <input name="q" autoFocus defaultValue={query} onChange={(e) => search(e.target.value)} placeholder="Buscar" className="h-12 w-40 bg-transparent text-sm outline-none" />
    </form>
  );
}
