import Link from 'next/link';
import { splitDraft } from '@finanzas/core/domain/rules';
import { ArrowLeftRight, Check, ChevronLeft, ChevronRight, ChevronUp, Clock, Link2, Sparkles } from 'lucide-react';
import { doMarkTransfer, doUndoReconcile, togglePaid } from '@/app/actions';
import { addMonths, monthLabel } from '@finanzas/core/domain/dates';
import { formatBRL } from '@finanzas/core/domain/money';
import { categoryNamer } from '@finanzas/core/features/categories';
import type { Ledger } from '@finanzas/core/features/reports';
import type { FormOptions } from '@/features/view';
import { BankLogo, type LogoProps } from './bank-logo';
import { CategoryPicker } from './category-picker';
import { EditEntry } from './entry-form';
import { ActionButton, Dialog, Form } from './forms';
import { PixJoin, PixParts } from './pix';
import { Selectable, SelectBox } from './selection';

export function PageHead({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-6 py-4">
      <h1 className="text-lg font-semibold">{title}</h1>
      {children}
    </header>
  );
}

/** Cartão de página: cabeçalho e conteúdo dentro do mesmo painel. */
export const Page = ({ children }: { children: React.ReactNode }) => <div className="card min-h-[calc(100vh-1.75rem)]">{children}</div>;

export function Panel({ title, children, className = '' }: { title: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <details open className={`panel card p-6 ${className}`}>
      <summary className="flex items-center justify-between font-semibold">
        {title}
        <ChevronUp size={18} className="chevron rotate-0 text-muted" />
      </summary>
      <div className="pt-5">{children}</div>
    </details>
  );
}

export function MonthNav({ month, path, params = {} }: { month: string; path: string; params?: Record<string, string | undefined> }) {
  const href = (m: string) => {
    const query = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) query.set(k, v);
    query.set('mes', m);
    return `${path}?${query}`;
  };
  return (
    <div className="flex items-center gap-2">
      <Link className="rounded-lg p-2 hover:bg-raised" href={href(addMonths(month, -1))} aria-label="Mês anterior">
        <ChevronLeft size={18} />
      </Link>
      <span className="min-w-40 text-center font-semibold">{monthLabel(month).replace(' de ', ' ')}</span>
      <Link className="rounded-lg p-2 hover:bg-raised" href={href(addMonths(month, 1))} aria-label="Próximo mês">
        <ChevronRight size={18} />
      </Link>
    </div>
  );
}

export function Bar({ value, max, color, height = 8 }: { value: number; max: number; color: string; height?: number }) {
  const width = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className="overflow-hidden rounded-sm bg-raised" style={{ height }}>
      <div className="h-full rounded-sm" style={{ width: `${width}%`, background: color }} />
    </div>
  );
}

export const limitColor = (spent: number, limit: number) => (spent > limit ? '#df535e' : spent > limit * 0.6 ? '#f59337' : '#43b466');

export const Empty = ({ children }: { children: React.ReactNode }) => <p className="py-8 text-center text-sm text-muted">{children}</p>;

const shortDay = (date: string) => `${date.slice(8)}/${date.slice(5, 7)}/${date.slice(2, 4)}`;
const number = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2 });

export function EntryList({
  entries,
  ledger,
  options,
  logos,
  pix,
}: {
  /** compras possíveis para cada Pix no crédito que ficou sem par */
  pix: Map<number, { id: number; description: string; date: string; cents: number }[]>;
  entries: Ledger['entries'];
  ledger: Ledger;
  options: FormOptions;
  logos: Map<number, LogoProps>;
}) {
  if (!entries.length) return <Empty>Nenhum lançamento neste período.</Empty>;
  const targets = ledger.accounts.filter((a) => !a.archived);
  const nameOf = categoryNamer(ledger.categories);
  const items = entries.map((e) => ({ id: e.id, cents: e.type === 'expense' ? -e.amountCents : e.type === 'income' ? e.amountCents : 0, series: Boolean(e.groupId || e.recurrenceId) }));
  const dates = [...new Set(entries.map((e) => e.date))];
  const byType = {
    expense: options.categories.filter((c) => c.type === 'expense'),
    income: options.categories.filter((c) => c.type === 'income'),
  };
  return (
    <Selectable items={items}>
      {dates.map((date) => (
        <section key={date}>
          <h3 className="flex items-center gap-3 pt-5 pb-1 text-xs text-muted">
            <span className={date === options.today ? 'font-semibold text-ink' : ''}>{date === options.today ? 'Hoje' : shortDay(date)}</span>
            <span className="h-px flex-1 bg-line" />
          </h3>
          {entries
            .filter((e) => e.date === date)
            .map((e) => {
              const account = ledger.accountById.get(e.accountId)!;
              const to = e.toAccountId ? ledger.accountById.get(e.toAccountId) : null;
              const category = e.categoryId ? ledger.categoryById.get(e.categoryId) : null;
              const shares = ledger.shares.filter((s) => s.entryId === e.id);
              const others = shares.reduce((sum, s) => sum + s.amountCents - s.forgivenCents, 0);
              const tags = ledger.entryTags.filter((t) => t.entryId === e.id);
              const legs = ledger.entries.filter((x) => x.pixEntryId === e.id);
              return (
                <div key={e.id}>
                <div data-entry={e.id} className="group flex min-h-13 items-center gap-3 rounded-xl px-1.5 py-1.5 text-sm hover:bg-raised/50 has-[>input:checked]:bg-accent-soft">
                  <SelectBox id={e.id} label={e.description} />
                  {e.type === 'transfer' ? (
                    <span className="flex size-[34px] shrink-0 items-center justify-center rounded-full bg-raised text-muted">
                      <ArrowLeftRight size={17} />
                    </span>
                  ) : (
                    <CategoryPicker
                      entryId={e.id}
                      current={e.categoryId}
                      categories={byType[e.type]}
                      series={Boolean(e.groupId || e.recurrenceId)}
                      tip={category ? nameOf(category) : 'Sem categoria'}
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">
                      {e.description}
                      {(e.categorySource === 'ai' || e.categorySource === 'history') && (
                        <span title={e.categorySource === 'ai' ? 'Categorizado pela IA' : 'Categorizado pelo seu histórico'}>
                          <Sparkles size={12} className="ml-1.5 inline text-muted" aria-label="Categoria automática" />
                        </span>
                      )}
                      {legs.length > 0 && <span className="ml-2 rounded-full border border-line px-2 py-0.5 text-xs font-normal text-muted">Pix no crédito</span>}
                      {e.installmentTotal ? (
                        <span className="ml-2 text-xs font-normal text-muted">
                          {e.installmentNumber}/{e.installmentTotal}
                        </span>
                      ) : null}
                    </p>
                    {(e.type === 'transfer' || tags.length > 0 || shares.length > 0 || e.recurrenceId) && (
                      <p className="truncate text-xs text-muted">
                        {[
                          e.type === 'transfer' ? `Para ${to?.name}` : '',
                          e.recurrenceId ? 'Conta fixa' : '',
                          ...tags.map((t) => `#${ledger.tagById.get(t.tagId)?.name}`),
                        ]
                          .filter(Boolean)
                          .join(', ')}
                        {shares.length > 0 && <span className="money text-warn"> Minha parte {formatBRL(e.amountCents - others)}</span>}
                      </p>
                    )}
                  </div>
                  {pix.has(e.id) && <PixJoin incomeId={e.id} cents={e.amountCents} candidates={pix.get(e.id)!} />}
                  {e.source === 'bank' && e.type === 'expense' && account.kind === 'account' && targets.length > 1 && (
                    <Dialog
                      title="Pagamento de fatura ou transferência"
                      className="row-action cursor-pointer text-muted opacity-0 group-hover:opacity-100 focus-visible:opacity-100 max-md:opacity-100 hover:text-ink"
                      label={<ArrowLeftRight size={15} />}
                    >
                      <Form action={doMarkTransfer} className="flex flex-col gap-3">
                        <input type="hidden" name="entryId" value={e.id} />
                        <p className="text-sm text-muted">Escolha o cartão pago ou a conta sua que recebeu. Deixa de contar como despesa.</p>
                        <select name="toAccountId" className="field">
                          {targets
                            .filter((c) => c.id !== e.accountId)
                            .map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                        </select>
                        <button className="btn-primary">Confirmar</button>
                      </Form>
                    </Dialog>
                  )}
                  {ledger.reconciled.has(e.id) && (
                    <ActionButton
                      action={doUndoReconcile}
                      fields={{ entryId: e.id }}
                      className="row-action flex cursor-pointer items-center gap-1 text-xs text-good"
                      confirm="O lançamento volta a ficar separado do que veio do banco."
                      confirmLabel="Desfazer"
                      title="Conciliado com o banco"
                    >
                      <Link2 size={15} />
                    </ActionButton>
                  )}
                  <EditEntry
                    options={options}
                    entry={{
                      ...e,
                      series: Boolean(e.groupId || e.recurrenceId),
                      tagIds: tags.map((t) => t.tagId),
                      shares: splitDraft(e.amountCents, shares, ledger.settlements, Boolean(e.groupId || e.recurrenceId)),
                    }}
                  />
                  <span className="row-action hidden w-6 justify-center md:flex">
                    {account.kind === 'account' && (
                      <ActionButton
                        action={togglePaid}
                        fields={{ id: e.id, paid: e.paid ? '0' : '1' }}
                        className={`cursor-pointer ${e.paid ? 'text-muted opacity-0 group-hover:opacity-100 focus-visible:opacity-100' : 'text-muted'}`}
                        title={e.paid ? 'Pago (clique para desmarcar)' : 'Previsto (clique para marcar como pago)'}
                      >
                        {e.paid ? <Check size={16} /> : <Clock size={16} />}
                      </ActionButton>
                    )}
                  </span>
                  <span className="hidden w-48 items-center gap-2 text-muted md:flex">
                    <BankLogo {...logos.get(account.id)!} size={22} square={account.kind === 'card'} />
                    <span className="truncate">{account.name}</span>
                  </span>
                  <span className={`money w-24 text-right font-medium ${e.type === 'income' ? 'text-good' : e.type === 'transfer' ? 'text-muted' : ''} ${e.paid ? '' : 'opacity-60'}`}>
                    {e.type === 'expense' ? '-' : e.type === 'income' ? '+' : ''}
                    {number.format(e.amountCents / 100)}
                  </span>
                </div>
                {legs.length > 0 && <PixParts charge={e} legs={legs} ledger={ledger} />}
                </div>
              );
            })}
        </section>
      ))}
    </Selectable>
  );
}
