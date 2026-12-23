'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { PERIOD_OPTIONS } from '@finanzas/core/domain/period';

/** Setas e menu do período. `keep` são os filtros que continuam na URL. */
export function PeriodPicker({
  label,
  previous,
  next,
  path,
  keep,
  start,
  end,
}: {
  label: string;
  previous: string;
  next: string;
  path: string;
  keep: string;
  start: string;
  end: string;
}) {
  const router = useRouter();
  const [view, setView] = useState<'closed' | 'menu' | 'range'>('closed');
  const [from, setFrom] = useState(start);
  const [to, setTo] = useState(end);

  const go = (params: Record<string, string>) => {
    const query = new URLSearchParams(keep);
    for (const [k, v] of Object.entries(params)) query.set(k, v);
    setView('closed');
    router.push(`${path}?${query}`);
  };

  return (
    <div className="flex items-center gap-2">
      <Link href={previous} aria-label="Período anterior" className="rounded-lg p-2 hover:bg-raised">
        <ChevronLeft size={18} />
      </Link>
      <div
        className="relative"
        onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setView('closed')}
        onKeyDown={(e) => e.key === 'Escape' && setView('closed')}
      >
        <button
          type="button"
          aria-expanded={view !== 'closed'}
          onClick={() => {
            setFrom(start);
            setTo(end);
            setView(view === 'closed' ? 'menu' : 'closed');
          }}
          className="min-w-40 cursor-pointer rounded-lg px-3 py-2 text-center text-base font-semibold hover:bg-raised"
        >
          {label}
        </button>
        {view === 'menu' && (
          <div className="menu top-full left-1/2 mt-1 -translate-x-1/2">
            {PERIOD_OPTIONS.map(([kind, text]) => (
              <button key={kind} type="button" className="menu-item justify-center" onClick={() => go(kind === 'mes' ? {} : { periodo: kind })}>
                {text}
              </button>
            ))}
            <button type="button" className="menu-item justify-center" onClick={() => setView('range')}>
              Escolher período
            </button>
          </div>
        )}
        {view === 'range' && (
          <div className="menu top-full left-1/2 mt-1 flex w-52 -translate-x-1/2 flex-col gap-2 !p-3">
            <input type="date" aria-label="De" autoFocus className="field !h-10" value={from} onChange={(e) => setFrom(e.target.value)} />
            <input type="date" aria-label="Até" className="field !h-10" value={to} onChange={(e) => setTo(e.target.value)} />
            <button type="button" className="btn-primary" disabled={!from || !to} onClick={() => go({ periodo: 'intervalo', de: from, ate: to })}>
              OK
            </button>
            <button type="button" className="cursor-pointer text-sm text-good" onClick={() => setView('menu')}>
              voltar
            </button>
          </div>
        )}
      </div>
      <Link href={next} aria-label="Próximo período" className="rounded-lg p-2 hover:bg-raised">
        <ChevronRight size={18} />
      </Link>
    </div>
  );
}
