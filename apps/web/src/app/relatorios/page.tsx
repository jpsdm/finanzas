import Link from 'next/link';
import { formatBRL } from '@finanzas/core/domain/money';
import { breakdown, cashflow, dailyTotals } from '@finanzas/core/features/reports';
import { getView, type Search } from '@/features/view';
import { BankLogo } from '@/ui/bank-logo';
import { Cashflow, Donut } from '@/ui/charts';
import { HeatCalendar } from '@/ui/heat-calendar';
import { CategoryIcon } from '@/ui/icons';
import { Empty, MonthNav, Page, PageHead } from '@/ui/parts';

const TABS = [
  ['categorias', 'Categorias'],
  ['fluxo', 'Entradas x Saídas'],
  ['contas', 'Contas'],
  ['tags', 'Tags'],
  ['calendario', 'Calendário'],
] as const;
const number = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2 });

export default async function Reports({ searchParams }: { searchParams: Search }) {
  const { ledger, month, params, logos } = await getView(searchParams);
  const tab = params.aba ?? 'categorias';
  const by = tab === 'contas' ? 'account' : tab === 'tags' ? 'tag' : 'category';

  const icon = (id: number, name: string, color: string) => {
    if (by === 'account') return <BankLogo {...logos.get(id)!} connected={false} />;
    const category = by === 'category' ? ledger.categoryById.get(id) : undefined;
    return <CategoryIcon name={name} icon={by === 'tag' ? 'tag' : category?.icon} color={color} />;
  };

  const section = (title: string, kind: 'expense' | 'income') => {
    const data = breakdown(ledger, month, by, kind);
    const total = data.reduce((sum, d) => sum + d.cents, 0);
    return (
      <section className="mb-10">
        <h2 className="mb-2 font-semibold text-muted">{title}</h2>
        {data.length ? (
          <div className="grid items-start gap-8 lg:grid-cols-2">
            <div>
              {data.map((d) => (
                <div key={d.id} className="flex items-center gap-3 border-b border-line py-2.5 text-sm">
                  {icon(d.id, d.name, d.color)}
                  <span className="min-w-0 flex-1 truncate font-medium">{d.name}</span>
                  <span className="text-right">
                    <span className="money block font-medium">{number.format(d.cents / 100)}</span>
                    <span className="text-xs text-muted">{number.format(Math.round((d.cents / total) * 10000) / 100)}%</span>
                  </span>
                </div>
              ))}
              <p className="pt-3 text-right text-sm text-muted">
                Total <strong className="money ml-2 text-ink">{formatBRL(total)}</strong>
              </p>
            </div>
            <Donut data={data} />
          </div>
        ) : (
          <Empty>Sem dados neste mês.</Empty>
        )}
      </section>
    );
  };

  return (
    <Page>
      <PageHead title="Relatórios">
        <MonthNav month={month} path="/relatorios" params={params} />
        <span className="hidden w-32 lg:block" />
      </PageHead>
      <div className="flex gap-2 overflow-x-auto border-b border-line px-6">
        {TABS.map(([id, label]) => (
          <Link key={id} className={`whitespace-nowrap ${tab === id ? 'tab-on' : 'tab'}`} href={`/relatorios?mes=${month}&aba=${id}`}>
            {label}
          </Link>
        ))}
      </div>
      <div className="p-6">
        {tab === 'calendario' ? (
          <HeatCalendar key={month} days={dailyTotals(ledger, month)} />
        ) : tab === 'fluxo' ? (
          <Cashflow data={cashflow(ledger, month)} />
        ) : (
          <>
            {section('Despesas', 'expense')}
            {section('Receitas', 'income')}
          </>
        )}
      </div>
    </Page>
  );
}
