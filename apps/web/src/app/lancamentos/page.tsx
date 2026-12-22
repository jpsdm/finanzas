import Link from 'next/link';
import { formatDate } from '@finanzas/core/domain/dates';
import { formatBRL } from '@finanzas/core/domain/money';
import { parsePeriod, periodLabel, shiftPeriod } from '@finanzas/core/domain/period';
import { categoryNamer } from '@finanzas/core/features/categories';
import { filterEntries, reconcileItems } from '@finanzas/core/features/listing';
import { ownAmounts } from '@finanzas/core/features/reports';
import { formOptions, getView, type Search } from '@/features/view';
import { BankLogo } from '@/ui/bank-logo';
import { NewEntry } from '@/ui/entry-form';
import { FilterMenu, SearchButton } from '@/ui/filter-menu';
import { CategoryIcon } from '@/ui/icons';
import { PeriodPicker } from '@/ui/period-picker';
import { Empty, EntryList, Page } from '@/ui/parts';
import { ReconcileList, type Candidate, type Planned } from '@/ui/reconcile';
import { pixCandidates } from '@finanzas/core/features/pix';

const PATH = '/lancamentos';
const TIME_KEYS = ['mes', 'periodo', 'de', 'ate'];

export default async function Entries({ searchParams }: { searchParams: Search }) {
  const view = await getView(searchParams);
  const { ledger, params, logos, today } = view;
  const options = formOptions(view);
  const period = parsePeriod(params, today);
  const reconciling = params.aba === 'conciliar';
  const { items, pools: found, owed } = await reconcileItems(view.db, ledger, period.end);
  const own = ownAmounts(ledger);

  const entries = (current: Record<string, string | undefined>) =>
    Object.entries(current).filter((x): x is [string, string] => Boolean(x[1]));
  const link = (changes: Record<string, string | undefined>) =>
    `${PATH}?${new URLSearchParams(entries({ ...params, ...changes }))}`;
  const filters = entries(params).filter(([k]) => !TIME_KEYS.includes(k));
  const keep = new URLSearchParams(filters).toString();
  const nav = (direction: 1 | -1) => `${PATH}?${new URLSearchParams([...filters, ...Object.entries(shiftPeriod(period, direction))])}`;

  const list = filterEntries(ledger, period, params);
  const total = list.reduce((sum, e) => sum + own(e).income - own(e).expense, 0);

  const nameOfAccount = (id: number) => ledger.accountById.get(id)?.name ?? '';
  const nameOfCategory = categoryNamer(ledger.categories);
  const reimbursable = ledger.categories.find((c) => c.system === 'reimbursable');
  const pools: Record<string, Candidate[]> = Object.fromEntries(
    Object.entries(found).map(([key, list]) => [key, list.map((c) => ({ ...c, account: nameOfAccount(c.accountId) }))]),
  );
  const planned: Planned[] = items.map((item) => {
    const category = item.categoryId ? ledger.categoryById.get(item.categoryId) : null;
    const share = item.kind === 'share';
    return {
      ...item,
      note: share ? 'Reembolsável' : nameOfAccount(item.accountId!),
      icon: share ? (
        <CategoryIcon name={reimbursable?.name} icon={reimbursable?.icon} color={reimbursable?.color} tip="Reembolsável" />
      ) : (
        <CategoryIcon name={category?.name} icon={category?.icon} color={category?.color} tip={category ? nameOfCategory(category) : 'Sem categoria'} />
      ),
    };
  });
  const receivables = params.tipo === 'income-unpaid' ? owed.filter((x) => x.entry.date >= period.start) : [];

  const menu = (key: string, label: string, items: { id: string | number; name: string; icon?: React.ReactNode }[]) => (
    <FilterMenu
      label={label}
      active={items.find((i) => String(i.id) === params[key])?.name}
      items={[
        { href: link({ [key]: undefined }), label: 'Tudo', on: !params[key] },
        ...items.map((i) => ({ href: link({ [key]: String(i.id) }), label: i.name, icon: i.icon, on: params[key] === String(i.id) })),
      ]}
    />
  );

  return (
    <Page>
      <header className="flex flex-wrap items-center justify-between gap-3 px-6 pt-5">
        <NewEntry options={options} />
        <PeriodPicker
          label={periodLabel(period)}
          previous={nav(-1)}
          next={nav(1)}
          path={PATH}
          keep={keep}
          start={period.start}
          end={period.end}
        />
        <span className="hidden w-32 lg:block" />
      </header>

      <div className="flex items-center gap-2 px-6 pt-5">
        <div className="flex min-h-12 flex-1 flex-wrap items-center gap-1 rounded-full bg-inset px-3">
          {menu('conta', 'Origem', options.accounts.map((a) => ({ id: a.id, name: a.name, icon: <BankLogo {...a.logo} size={20} connected={false} /> })))}
          {menu('tipo', 'Tipo', [
            { id: 'expense', name: 'Despesas' },
            { id: 'expense-unpaid', name: 'Despesas não pagas' },
            { id: 'income', name: 'Receitas' },
            { id: 'income-unpaid', name: 'Receitas não recebidas' },
            { id: 'transfer', name: 'Transferências' },
          ])}
          {menu('categoria', 'Categorias', options.categories.map((c) => ({ id: c.id, name: c.name, icon: <CategoryIcon name={c.name} icon={c.icon} color={c.color} size={20} /> })))}
          {menu('tag', 'Tags', options.tags)}
        </div>
        <SearchButton path={PATH} params={entries({ ...params, q: undefined })} query={params.q} />
      </div>

      <div className="flex gap-2 px-6 pt-3 text-sm font-semibold">
        <Link className={`px-3 py-2 ${reconciling ? 'text-muted' : 'text-good'}`} href={link({ aba: undefined })}>
          Todos
        </Link>
        <Link className={`flex items-center gap-2 px-3 py-2 ${reconciling ? 'text-good' : 'text-muted'}`} href={link({ aba: 'conciliar' })}>
          Para conciliar
          <span className="rounded-full border border-line px-1.5 text-xs text-muted">{planned.length}</span>
        </Link>
      </div>

      <div className="px-6 pb-6">
        {reconciling ? (
          <>
            <div className="grid gap-12 py-3 text-xs text-muted md:grid-cols-2">
              <p>Lançamentos previstos ou manuais</p>
              <p className="md:text-right">Lançamentos da conexão bancária</p>
            </div>
            <ReconcileList items={planned} pools={pools} />
            {!planned.length && <Empty>Nada para conciliar. Entram aqui lançamentos manuais de contas conectadas e valores a receber.</Empty>}
          </>
        ) : (
          <>
            {(list.length > 0 || !receivables.length) && <div key={JSON.stringify([params, period])}>
                <EntryList entries={list} ledger={ledger} options={options} logos={logos} pix={await pixCandidates(view.db)} />
              </div>}
            {receivables.length > 0 && (
              <section className="pt-5">
                <h3 className="pb-2 text-xs text-muted">A receber de outras pessoas (fora do total)</h3>
                {receivables.map((x) => (
                  <Link key={x.id} href={link({ aba: 'conciliar' })} className="flex items-center gap-3 rounded-xl px-1.5 py-2 text-sm hover:bg-raised/50">
                    <CategoryIcon name={reimbursable?.name} icon={reimbursable?.icon} color={reimbursable?.color} />
                    <span className="min-w-0 flex-1 truncate">
                      {x.person.name} · {x.entry.description}
                      <span className="block text-xs text-muted">Reembolsável, {formatDate(x.entry.date)}</span>
                    </span>
                    <span className="money font-medium text-warn">+{formatBRL(x.openCents)}</span>
                  </Link>
                ))}
              </section>
            )}
            <div className="mt-6 flex items-center justify-end gap-6 border-t border-line pt-5 text-sm">
              <span className="text-muted">total</span>
              <strong className={`money text-base ${total < 0 ? 'text-bad' : 'text-info'}`}>{formatBRL(total)}</strong>
              <NewEntry options={options} className="btn-icon" iconOnly />
            </div>
          </>
        )}
      </div>
    </Page>
  );
}
