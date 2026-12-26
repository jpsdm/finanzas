'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  CalendarDays, CalendarRange, ChartNoAxesColumnIncreasing, CreditCard, Gauge, Landmark, LayoutDashboard, Link2, ListChecks, PanelLeftClose,
  PanelLeftOpen, Settings, Shapes, Tag, Target, Users,
} from 'lucide-react';
import { autoSync } from '@/app/actions';

const MAIN = [
  ['/', 'Visão geral', LayoutDashboard],
  ['/planejamento', 'Planejamento', CalendarRange],
  ['/lancamentos', 'Lançamentos', ListChecks],
  ['/agenda', 'Agenda', CalendarDays],
  ['/relatorios', 'Relatórios', ChartNoAxesColumnIncreasing],
  ['/limites', 'Limite de gastos', Target],
  ['/analise', 'Score e riscos', Gauge],
  ['/pessoas', 'Reembolsos', Users],
  ['/conexoes', 'Conexão bancária', Link2],
] as const;

const REGISTERS = [
  ['/contas', 'Contas', Landmark],
  ['/cartoes', 'Cartões', CreditCard],
  ['/categorias', 'Categorias', Shapes],
  ['/tags', 'Tags', Tag],
] as const;

const SETTINGS = ['/configuracoes', 'Configurações', Settings] as const;

export function Nav({ accounts, cards, version }: { accounts: number; cards: number; version: string }) {
  const path = usePathname();
  const [small, setSmall] = useState(false);
  useEffect(() => {
    void autoSync();
    try {
      setSmall(localStorage.getItem('nav') === 'small');
      document.documentElement.classList.toggle('hide-values', localStorage.getItem('hide') === '1');
    } catch {}
  }, []);
  const toggle = () => {
    setSmall(!small);
    try {
      localStorage.setItem('nav', small ? 'full' : 'small');
    } catch {}
  };
  const counts: Record<string, number> = { '/contas': accounts, '/cartoes': cards };

  const item = ([href, label, Icon]: (typeof MAIN)[number] | (typeof REGISTERS)[number] | typeof SETTINGS) => {
    const on = href === '/' ? path === '/' : path.startsWith(href);
    return (
      <Link
        key={href}
        href={href}
        title={label}
        className={`flex items-center gap-3 whitespace-nowrap rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors ${
          on ? 'bg-accent-soft text-ink [&>svg]:text-good' : 'text-muted hover:bg-raised hover:text-ink'
        }`}
      >
        <Icon size={18} strokeWidth={1.8} />
        <span className={small ? 'md:hidden' : ''}>{label}</span>
        {counts[href] !== undefined && !small && (
          <span className="ml-auto hidden min-w-5 rounded-full border border-line px-1.5 text-center text-xs text-muted md:block">
            {counts[href]}
          </span>
        )}
      </Link>
    );
  };

  return (
    <nav
      className={`card flex shrink-0 gap-1 overflow-x-auto p-3 md:sticky md:top-3.5 md:h-[calc(100vh-1.75rem)] md:flex-col md:overflow-y-auto ${small ? 'md:w-[4.6rem]' : 'md:w-64'}`}
    >
      <div className={`mb-2 hidden items-center border-b border-line pb-3 md:flex ${small ? 'justify-center' : 'justify-between px-1.5'}`}>
        {!small && (
          <span className="flex items-center gap-2 text-xl font-bold tracking-tight">
            <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden>
              <rect x="2" y="12" width="5" height="10" rx="2" fill="#3fa65e" opacity=".55" />
              <rect x="9.5" y="7" width="5" height="15" rx="2" fill="#3fa65e" opacity=".8" />
              <rect x="17" y="2" width="5" height="20" rx="2" fill="#3fa65e" />
            </svg>
            finanzas
          </span>
        )}
        <button type="button" onClick={toggle} aria-label={small ? 'Expandir menu' : 'Recolher menu'} className="btn-icon !size-9 !rounded-full">
          {small ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
        </button>
      </div>
      {MAIN.map(item)}
      <div className="hidden h-5 shrink-0 md:block" />
      {REGISTERS.map(item)}
      <div className="flex shrink-0 flex-col gap-1 md:mt-auto md:border-t md:border-line md:pt-2">
        {item(SETTINGS)}
        <p className="hidden text-center text-xs text-muted md:block">
          {small ? '' : 'Versão '}
          {version}
        </p>
      </div>
    </nav>
  );
}
