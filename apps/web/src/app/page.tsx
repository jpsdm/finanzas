import Link from 'next/link';
import { CalendarClock, ChevronDown, CirclePlus, Clock, CreditCard, Plus, Settings, WalletCards } from 'lucide-react';
import { addMonths, formatDate, monthLabel, monthOf } from '@finanzas/core/domain/dates';
import { formatBRL } from '@finanzas/core/domain/money';
import { shortDate } from '@finanzas/core/domain/period';
import { accountBalance, budgetStatus, cardAvailable, invoice, monthTotals } from '@finanzas/core/features/reports';
import { loadPlan } from '@finanzas/core/features/planning';
import { listShares } from '@finanzas/core/features/sharing';
import { categoryNamer } from '@finanzas/core/features/categories';
import { formOptions, getView } from '@/features/view';
import { BankLogo } from '@/ui/bank-logo';
import { NewEntry } from '@/ui/entry-form';
import { HideValues } from '@/ui/hide-values';
import { CategoryIcon } from '@/ui/icons';
import { Bar, Empty, limitColor, Panel } from '@/ui/parts';
import { UpcomingSalary } from '@/ui/planning';

export default async function Home() {
  const view = await getView();
  const { ledger, month, today, logos, connections } = view;
  const totals = monthTotals(ledger, month);
  const plan = await loadPlan(view.db, ledger, today);
  const active = ledger.accounts.filter((a) => !a.archived);
  const accounts = active.filter((a) => a.kind === 'account');
  const cards = active.filter((a) => a.kind === 'card');
  const hour = Number(new Intl.DateTimeFormat('pt-BR', { hour: 'numeric', hourCycle: 'h23', timeZone: 'America/Sao_Paulo' }).format(new Date()));
  const greeting = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';

  // fatura em aberto mais próxima do vencimento
  const bills = cards.map((card) => {
    const months = [-1, 0, 1, 2].map((n) => addMonths(monthOf(today), n));
    const m = months.find((x) => invoice(ledger, card.id, x).open > 0 && invoice(ledger, card.id, x).dueDate >= today) ?? months[2]!;
    return { card, month: m, ...invoice(ledger, card.id, m) };
  });

  const pending = (type: 'expense' | 'income') =>
    ledger.entries
      .filter((e) => e.type === type && !e.paid && ledger.accountById.get(e.accountId)?.kind === 'account')
      .map((e) => {
        const category = e.categoryId ? ledger.categoryById.get(e.categoryId) : null;
        return {
          key: `e${e.id}`,
          label: e.description,
          date: e.date,
          cents: e.amountCents,
          icon: <CategoryIcon name={category?.name} icon={category?.icon} color={category?.color} tip={category ? categoryNamer(ledger.categories)(category) : 'Sem categoria'} />,
        };
      });
  // só o que vence até o fim do período do topo (os atrasados continuam aparecendo)
  const end = invoiceEnd(month);
  const toPay = [
    ...pending('expense'),
    ...bills
      .filter((b) => b.open > 0)
      .map((b) => ({
        key: `c${b.card.id}`,
        label: `Fatura ${b.card.name}`,
        date: b.dueDate,
        cents: b.open,
        icon: (
          <span className="flex size-[34px] items-center justify-center rounded-full bg-raised text-muted">
            <CreditCard size={17} />
          </span>
        ),
      })),
  ]
    .filter((i) => i.date <= end)
    .sort((a, b) => a.date.localeCompare(b.date));
  const reimbursable = ledger.categories.find((c) => c.system === 'reimbursable');
  const owed = (await listShares(view.db)).filter((x) => x.openCents > 0 && monthOf(x.entry.date) <= month);
  const toReceive = [
    ...pending('income'),
    ...owed.map((x) => ({
      key: `s${x.id}`,
      label: `${x.person.name} · ${x.entry.description}`,
      date: x.entry.date,
      cents: x.openCents,
      reimbursable: true,
      icon: <CategoryIcon name={reimbursable?.name} icon={reimbursable?.icon} color={reimbursable?.color} tip="Reembolsável" />,
    })),
  ]
    .filter((i) => i.date <= end)
    .sort((a, b) => a.date.localeCompare(b.date));
  const limits = (await budgetStatus(view.db, ledger, month)).filter((b) => b.limitCents);

  const rows = (items: typeof toPay, sign: string) =>
    items.map((i) => (
      <div key={i.key} className="flex items-center gap-3 py-2.5 text-sm">
        {i.icon}
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 truncate font-medium">
            {i.label}
            <Clock size={13} className="shrink-0 text-muted" />
          </p>
          <p className={`text-xs ${i.date < today && !('reimbursable' in i) ? 'text-bad' : 'text-muted'}`}>
            {'reimbursable' in i ? 'Reembolsável, compra em' : i.date < today ? 'Venceu' : 'Vence'} {formatDate(i.date)}
          </p>
        </div>
        <span className="money text-muted">
          {sign} {formatBRL(i.cents)}
        </span>
      </div>
    ));

  const upcoming = (title: string, items: typeof toPay, sign: string) => (
    <Panel title={title}>
      <p className="mb-2 flex items-center justify-center gap-2 rounded-xl bg-inset py-3.5 text-sm text-muted">
        <CalendarClock size={17} /> Próximos vencimentos ({items.length})
      </p>
      {rows(items.slice(0, 4), sign)}
      {items.length > 4 && (
        <details className="group flex flex-col">
          <summary className="btn mx-auto mt-2 flex w-fit list-none group-open:mb-2">
            <ChevronDown size={15} className="group-open:rotate-180" /> Ver mais
          </summary>
          {rows(items.slice(4, 30), sign)}
        </details>
      )}
      {!items.length && <Empty>Nada pendente.</Empty>}
    </Panel>
  );

  const summaryLine = (label: string, cents: number) => (
    <div className="mb-4 border-b border-line pb-5">
      <div className="border-l-4 border-accent pl-3">
        <p className="text-xs text-muted">{label}</p>
        <p className="money text-lg font-bold">{formatBRL(cents)}</p>
      </div>
    </div>
  );

  return (
    <div className="flex flex-col gap-5">
      <header className="card flex flex-wrap items-center gap-4 px-7 py-3.5 text-sm">
        <p className="text-muted">{greeting}</p>
        <span className="h-5 w-px bg-line" />
        <p className="mr-auto text-muted">
          Período atual <strong className="text-ink">{shortDate(`${month}-01`)} - {shortDate(invoiceEnd(month))}</strong>
        </p>
        <NewEntry options={formOptions(view)} />
      </header>

      <UpcomingSalary plan={plan} />

      <section className="card flex flex-wrap items-center justify-between gap-6 p-7">
        <div className="flex flex-wrap items-center gap-6">
          <HideValues />
          {(
            [
              ['Receita mensal', totals.income, 'text-good'],
              ['Despesa mensal', totals.expense, 'text-bad'],
            ] as const
          ).map(([label, value, color], i) => (
            <div key={label} className={i ? 'border-l border-line pl-6' : ''}>
              <p className="flex items-center gap-2 text-sm text-muted">
                {label} <WalletCards size={17} className={color} />
              </p>
              <p className="money mt-1 text-xl font-bold">{formatBRL(value)}</p>
            </div>
          ))}
        </div>
        <div className="min-w-60 rounded-2xl border border-line bg-inset p-4">
          <div className="flex items-center justify-between text-xs text-muted">
            Conexões ativas
            <Link href="/conexoes" aria-label="Conectar banco" className="text-good">
              <Plus size={18} />
            </Link>
          </div>
          <div className="mt-3 flex gap-3">
            {connections.map((c) => {
              const account = ledger.accounts.find((a) => a.connectionId === c.id);
              return account ? <BankLogo key={c.id} {...logos.get(account.id)!} connected={false} size={30} /> : null;
            })}
            <Link href="/conexoes" aria-label="Adicionar conexão" className="size-[30px] rounded-lg border border-dashed border-line" />
          </div>
        </div>
      </section>

      <div className="grid items-start gap-5 xl:grid-cols-2">
        <div className="flex flex-col gap-5">
          <Panel title="Minhas contas">
            {summaryLine('Saldo geral', accounts.reduce((sum, a) => sum + accountBalance(ledger, a.id), 0))}
            {accounts.map((a) => (
              <Link key={a.id} href={`/lancamentos?conta=${a.id}`} className="flex items-center gap-3 rounded-xl py-2.5 text-sm hover:bg-raised/50">
                <BankLogo {...logos.get(a.id)!} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{a.name}</p>
                  <p className="text-xs text-muted">{a.pluggyAccountId ? 'Conta conectada' : 'Conta manual'}</p>
                </div>
                <span className="money font-medium text-info">{formatBRL(accountBalance(ledger, a.id))}</span>
              </Link>
            ))}
            <div className="mt-4 flex justify-between">
              <Link href="/contas" aria-label="Gerenciar contas" className="btn-icon">
                <Settings size={17} />
              </Link>
              <Link href="/contas" className="btn-soft">
                <CirclePlus size={16} /> Adicionar conta
              </Link>
            </div>
          </Panel>
          {upcoming('Despesas a pagar', toPay, '-')}
          {upcoming('Receitas a receber', toReceive, '+')}
        </div>

        <div className="flex flex-col gap-5">
          <Panel title="Meus cartões">
            {summaryLine(
              `Faturas de ${monthLabel(addMonths(monthOf(today), 1)).split(' ')[0]}`,
              bills.reduce((sum, b) => sum + b.open, 0),
            )}
            {bills.map((b) => {
              const available = cardAvailable(ledger, b.card.id);
              return (
                <div key={b.card.id} className="mb-3">
                  <div className="flex items-center gap-3 py-2 text-sm">
                    <BankLogo {...logos.get(b.card.id)!} square />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{b.card.name}</p>
                      <p className="text-xs text-muted">{b.card.pluggyAccountId ? 'Cartão conectado' : 'Cartão manual'}</p>
                    </div>
                    <Link href={`/cartoes/${b.card.id}?mes=${b.month}`} className="btn">
                      Ver fatura
                    </Link>
                  </div>
                  <div className="flex justify-between rounded-2xl bg-inset px-5 py-3.5 text-sm">
                    <div>
                      <p className="text-xs text-muted">Disponível</p>
                      <p className="money font-semibold">{available === null ? 'sem limite' : formatBRL(available)}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-xs text-muted">
                        Fatura atual (venc. {Number(b.dueDate.slice(8))}/{Number(b.dueDate.slice(5, 7))})
                      </p>
                      <p className={`money font-semibold ${b.open ? 'text-bad' : 'text-good'}`}>{formatBRL(b.open)}</p>
                    </div>
                  </div>
                </div>
              );
            })}
            <div className="mt-4 flex justify-between">
              <Link href="/cartoes" aria-label="Gerenciar cartões" className="btn-icon">
                <Settings size={17} />
              </Link>
              <Link href="/cartoes" className="btn-soft">
                <CirclePlus size={16} /> Adicionar cartão
              </Link>
            </div>
          </Panel>

          <Panel title={`Limite de gastos - ${monthLabel(month).split(' ')[0]}`}>
            {limits.map((l) => {
              const left = l.limitCents - l.spentCents;
              return (
                <div key={l.category.id} className="mb-3 flex items-start gap-3 rounded-2xl border border-line bg-inset p-4 text-sm">
                  <CategoryIcon name={l.category.name} icon={l.category.icon} color={l.category.color} />
                  <div className="min-w-0 flex-1">
                    <p className="mb-2 font-medium">{l.category.name}</p>
                    <div className="flex items-center gap-4">
                      <div className="flex-1">
                        <Bar value={l.spentCents} max={l.limitCents} color={limitColor(l.spentCents, l.limitCents)} />
                      </div>
                      <span className="w-11 text-right font-semibold">{Math.round((l.spentCents / l.limitCents) * 100)}%</span>
                    </div>
                    <p className="money mt-2 flex flex-wrap gap-x-4 text-xs text-muted">
                      <span>Limite: <strong className="text-ink">{formatBRL(l.limitCents)}</strong></span>
                      <span>Gasto mensal: <strong className="text-bad">{formatBRL(l.spentCents)}</strong></span>
                      <span>Disponível: <strong className={left < 0 ? 'text-bad' : 'text-good'}>{formatBRL(left)}</strong></span>
                    </p>
                  </div>
                </div>
              );
            })}
            {!limits.length && (
              <Empty>
                <Link href="/limites" className="btn-link">Definir limites por categoria</Link>
              </Empty>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}

const invoiceEnd = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y!, m!, 0)).toISOString().slice(0, 10);
};
