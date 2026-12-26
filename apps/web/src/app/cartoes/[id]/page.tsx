import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { payInvoice } from '@/app/actions';
import { addMonths, formatDate, monthLabel } from '@finanzas/core/domain/dates';
import { formatBRL } from '@finanzas/core/domain/money';
import { invoice } from '@finanzas/core/features/reports';
import { formOptions, getView, type Search } from '@/features/view';
import { BankLogo } from '@/ui/bank-logo';
import { NewEntry } from '@/ui/entry-form';
import { Dialog, Form } from '@/ui/forms';
import { EntryList, Page } from '@/ui/parts';
import { MoneyInput } from '@/ui/money-input';
import { pixCandidates } from '@finanzas/core/features/pix';
import { DateInput } from '@/ui/date-input';

export default async function CardInvoice({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  const view = await getView(searchParams);
  const { ledger, today, logos } = view;
  const card = ledger.accountById.get(Number((await params).id));
  if (!card || card.kind !== 'card') notFound();
  const options = formOptions(view);

  // sem mês na URL: mostra a próxima fatura a vencer
  const current = [0, 1, 2].map((n) => addMonths(view.month, n)).find((m) => invoice(ledger, card.id, m).dueDate >= today) ?? view.month;
  const month = view.params.mes ? view.month : current;
  const bill = invoice(ledger, card.id, month);
  const items = [...bill.items].sort((a, b) => b.date.localeCompare(a.date));
  const [monthName, year] = monthLabel(month).split(' de ');

  return (
    <Page>
      <div className="grid gap-6 p-6 lg:grid-cols-[15rem_1fr]">
        <aside className="flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <BankLogo {...logos.get(card.id)!} size={40} square />
            <div>
              <h1 className="font-semibold">{card.name}</h1>
              <p className="text-xs text-muted">{card.pluggyAccountId ? 'Cartão conectado' : 'Cartão manual'}</p>
            </div>
          </div>
          <div className="flex items-center justify-between rounded-xl border border-line px-1 py-1">
            <Link href={`/cartoes/${card.id}?mes=${addMonths(month, -1)}`} aria-label="Fatura anterior" className="rounded-lg p-2 hover:bg-raised">
              <ChevronLeft size={17} />
            </Link>
            <p className="text-center text-xs text-muted">
              Fatura
              <span className="block text-sm font-semibold text-ink">{monthName!.toLowerCase()} {year}</span>
            </p>
            <Link href={`/cartoes/${card.id}?mes=${addMonths(month, 1)}`} aria-label="Próxima fatura" className="rounded-lg p-2 hover:bg-raised">
              <ChevronRight size={17} />
            </Link>
          </div>
          <div className="rounded-2xl bg-inset p-4">
            <p className="text-xs text-muted">Fatura total</p>
            <p className="money text-2xl font-bold">{formatBRL(bill.total)}</p>
            {bill.unlisted > 0 && (
              <p className="money mt-1 text-xs text-warn">{formatBRL(bill.unlisted)} cobrados pelo banco sem lançamento importado</p>
            )}
            {bill.credit > 0 && (
              <p className="money mt-1 text-xs text-good">Já descontado o crédito da fatura anterior: {formatBRL(bill.credit)}</p>
            )}
            <dl className="mt-3 grid grid-cols-2 gap-2 text-xs text-muted">
              <div><dt>Fechamento</dt><dd className="text-sm text-ink">{formatDate(bill.closingDate).slice(0, 5)}</dd></div>
              <div><dt>Vence</dt><dd className="text-sm text-ink">{formatDate(bill.dueDate).slice(0, 5)}</dd></div>
              <div><dt>Pago</dt><dd className="money text-sm text-good">{formatBRL(bill.paid)}</dd></div>
              <div><dt>Em aberto</dt><dd className="money text-sm text-bad">{formatBRL(bill.open)}</dd></div>
            </dl>
            {bill.open > 0 && (
              <div className="mt-4 [&>button]:w-full">
                <Dialog title="Informar pagamento" className="btn-soft" label="Informar pagamento">
                  <Form action={payInvoice} className="flex flex-col gap-4">
                    <input type="hidden" name="cardId" value={card.id} />
                    <input type="hidden" name="month" value={month} />
                    <label className="label">
                      Pago com a conta
                      <select name="accountId" className="field">
                        {options.accounts
                          .filter((a) => a.kind === 'account')
                          .map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name}
                            </option>
                          ))}
                      </select>
                    </label>
                    <label className="label">
                      Valor
                      <MoneyInput name="amount" className="field" defaultValue={(bill.open / 100).toFixed(2).replace('.', ',')} />
                    </label>
                    <label className="label">
                      Data
                      <DateInput name="date" defaultValue={today} />
                    </label>
                    <button className="btn-primary">Salvar pagamento</button>
                  </Form>
                </Dialog>
              </div>
            )}
          </div>
        </aside>
        <div>
          <NewEntry options={options} accountId={card.id} />
          <div key={month}>
            <EntryList entries={items} ledger={ledger} options={options} logos={logos} pix={await pixCandidates(view.db)} />
          </div>
        </div>
      </div>
    </Page>
  );
}
