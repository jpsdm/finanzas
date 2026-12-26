import Link from 'next/link';
import { Plus, X } from 'lucide-react';
import { saveEvent, toggleEvent } from '@/app/actions';
import { dateInMonth, daysInMonth, formatDate } from '@finanzas/core/domain/dates';
import { formatBRL } from '@finanzas/core/domain/money';
import { agendaEventsOf, invoice } from '@finanzas/core/features/reports';
import { getView, type Search } from '@/features/view';
import { ActionButton, Form } from '@/ui/forms';
import { MonthNav, Page, PageHead } from '@/ui/parts';
import { DateInput } from '@/ui/date-input';

const CHIPS = [
  ['compromissos', 'Compromissos', '#6f95e8'],
  ['contas', 'Contas e faturas', '#f59337'],
  ['receitas', 'Receitas previstas', '#43b466'],
  ['concluidos', 'Concluídos', '#8c8b86'],
] as const;

export default async function Agenda({ searchParams }: { searchParams: Search }) {
  const { db, ledger, month, today, params } = await getView(searchParams);
  const off = new Set((params.ocultar ?? '').split(',').filter(Boolean));
  const events = await agendaEventsOf(db, month);
  const planned = ledger.entries.filter(
    (e) => e.date.startsWith(month) && e.type !== 'transfer' && ledger.accountById.get(e.accountId)?.kind === 'account',
  );
  const bills = ledger.accounts
    .filter((a) => a.kind === 'card' && !a.archived)
    .map((card) => ({ card, ...invoice(ledger, card.id, month) }))
    .filter((b) => b.total > 0);

  type Item = { key: string; date: string; group: (typeof CHIPS)[number][0]; done: boolean; text: string; eventId?: number };
  const items: Item[] = [
    ...planned.map((e) => ({
      key: `e${e.id}`,
      date: e.date,
      group: e.type === 'income' ? ('receitas' as const) : ('contas' as const),
      done: e.paid,
      text: `${formatBRL(e.amountCents)} ${e.description}`,
    })),
    ...bills.map((b) => ({ key: `c${b.card.id}`, date: b.dueDate, group: 'contas' as const, done: !b.open, text: `${formatBRL(b.total)} Fatura ${b.card.name}` })),
    ...events.map((e) => ({ key: `v${e.id}`, date: e.date, group: 'compromissos' as const, done: e.done, text: e.title, eventId: e.id })),
  ];
  const visible = items.filter((i) => !off.has(i.group) && !(i.done && off.has('concluidos')));
  const open = (type: 'expense' | 'income') => planned.filter((e) => e.type === type && !e.paid).reduce((sum, e) => sum + e.amountCents, 0);
  const todayItems = items.filter((i) => i.date === today && !i.done);

  const offset = new Date(`${month}-01T00:00:00Z`).getUTCDay();
  const days = Array.from({ length: daysInMonth(month) }, (_, i) => dateInMonth(month, i + 1));
  const toggle = (chip: string) => {
    const next = new Set(off);
    if (!next.delete(chip)) next.add(chip);
    return `/agenda?mes=${month}&ocultar=${[...next].join(',')}`;
  };

  const summary = (label: string, value: string, note: string) => (
    <div className="rounded-2xl bg-inset p-4">
      <p className="text-xs text-muted">{label}</p>
      <p className="money mt-1 font-bold">{value}</p>
      <p className="text-xs text-muted">{note}</p>
    </div>
  );

  return (
    <Page>
      <PageHead title="Agenda">
        <MonthNav month={month} path="/agenda" params={params} />
        <span className="hidden w-32 lg:block" />
      </PageHead>
      <div className="flex flex-col gap-4 p-6">
        <Form action={saveEvent} className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-inset p-2">
          <Plus size={16} className="ml-2 text-good" />
          <input name="title" className="h-10 min-w-40 flex-1 bg-transparent text-sm outline-none" placeholder="Adicionar compromisso, ex.: dentista" required />
          <DateInput name="date" aria-label="Data" className="!h-10" wrapperClass="w-40" defaultValue={today} required />
          <button className="btn-primary">Adicionar</button>
        </Form>
        <div className="flex flex-wrap gap-2">
          {CHIPS.map(([id, label, color]) => (
            <Link key={id} href={toggle(id)} aria-pressed={!off.has(id)} className={`btn !rounded-full !py-1.5 text-xs ${off.has(id) ? 'opacity-40' : ''}`}>
              <span className="size-2 rounded-full" style={{ background: color }} />
              {label}
              <span className="text-muted">{items.filter((i) => (id === 'concluidos' ? i.done : i.group === id)).length}</span>
            </Link>
          ))}
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {summary(
            `Hoje, ${formatDate(today).slice(0, 5)}`,
            `${todayItems.length} ${todayItems.length === 1 ? 'pendência' : 'pendências'}`,
            todayItems[0]?.text ?? 'Nada pendente hoje',
          )}
          {summary('Ainda a pagar no mês', formatBRL(open('expense') + bills.reduce((s, b) => s + b.open, 0)), 'Contas e faturas em aberto')}
          {summary('A receber no mês', formatBRL(open('income')), 'Receitas previstas')}
        </div>
        <div className="overflow-x-auto">
          <div className="grid min-w-[44rem] grid-cols-7 overflow-hidden rounded-2xl border border-line text-xs">
            {['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'].map((d) => (
              <p key={d} className="border-b border-line p-2 text-muted">{d}</p>
            ))}
            {Array.from({ length: offset }, (_, i) => (
              <div key={i} className="border-r border-b border-line" />
            ))}
            {days.map((day) => (
              <div key={day} className={`min-h-28 border-r border-b border-line p-1.5 ${day === today ? 'bg-accent-soft/40' : ''}`}>
                <p className={`mb-1 flex size-6 items-center justify-center rounded-full font-medium ${day === today ? 'bg-accent text-white' : ''}`}>
                  {Number(day.slice(8))}
                </p>
                {visible
                  .filter((i) => i.date === day)
                  .map((i) => {
                    const color = CHIPS.find(([id]) => id === i.group)![2];
                    return (
                      <div
                        key={i.key}
                        title={i.text}
                        className={`money mb-1 flex items-center gap-1 rounded-md px-1.5 py-1 ${i.done ? 'line-through opacity-50' : ''}`}
                        style={{ background: `${color}26` }}
                      >
                        <span className="size-1.5 shrink-0 rounded-full" style={{ background: color }} />
                        {i.eventId ? (
                          <>
                            <ActionButton action={toggleEvent} fields={{ id: i.eventId, done: i.done ? '0' : '1' }} className="min-w-0 flex-1 cursor-pointer truncate text-left" title="Concluir">
                              {i.text}
                            </ActionButton>
                            <ActionButton action={toggleEvent} fields={{ id: i.eventId, remove: '1' }} className="flex cursor-pointer text-muted" confirm={`Excluir o compromisso “${i.text}”?`} title="Excluir compromisso">
                              <X size={12} />
                            </ActionButton>
                          </>
                        ) : (
                          <span className="truncate">{i.text}</span>
                        )}
                      </div>
                    );
                  })}
              </div>
            ))}
          </div>
        </div>
      </div>
    </Page>
  );
}
