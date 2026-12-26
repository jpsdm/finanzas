import { CalendarRange } from 'lucide-react';
import { doCreateSalary, doMoveToSalary, doSetSalary } from '@/app/actions';
import { formatDate } from '@finanzas/core/domain/dates';
import { formatBRL } from '@finanzas/core/domain/money';
import { loadPlan, type Plan } from '@finanzas/core/features/planning';
import { getView } from '@/features/view';
import { ActionButton, Dialog, Form } from '@/ui/forms';
import { Empty, Page, PageHead } from '@/ui/parts';
import { PlanWarnings, signClass } from '@/ui/planning';
import { MoneyInput } from '@/ui/money-input';
import { DateInput } from '@/ui/date-input';

const short = (date: string) => formatDate(date).slice(0, 5);
type Cycle = Plan['cycles'][number];

export default async function Planning() {
  const { db, ledger, today } = await getView();
  const plan = await loadPlan(db, ledger, today);
  const accounts = ledger.accounts.filter((a) => !a.archived && a.kind === 'account');
  const rules = plan.incomeRecurrences.filter((r) => !r.endDate || r.endDate >= today);
  const salaries = plan.cycles.flatMap((c) => (c.salary ? [c.salary] : []));
  const [current, ...next] = plan.cycles;

  const setup = (
    <div className="flex flex-col gap-4">
      {rules.length > 0 && (
        <ul className="flex flex-col">
          {rules.map((r) => (
            <li key={r.id} className="flex items-center gap-3 border-b border-line py-2.5 text-sm">
              <span className="min-w-0 flex-1 truncate">{r.description}</span>
              <span className="money text-muted">{formatBRL(r.amountCents)}</span>
              {r.salary ? (
                <span className="text-good">Seu salário</span>
              ) : (
                <ActionButton action={doSetSalary} fields={{ recurrenceId: r.id }} className="btn">
                  É o meu salário
                </ActionButton>
              )}
            </li>
          ))}
        </ul>
      )}
      {plan.hasSalary ? (
        <p className="text-sm text-muted">
          Para mudar o valor ou o dia, edite o salário em Lançamentos e escolha “Esta e as próximas”.
        </p>
      ) : accounts.length > 0 ? (
        <Form action={doCreateSalary} className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
          <label className="label">
            Valor do salário
            <MoneyInput name="amount" className="field" required />
          </label>
          <label className="label">
            Próximo recebimento
            <DateInput name="date" defaultValue={today} required />
          </label>
          <label className="label">
            Conta
            <select name="accountId" className="field">
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </label>
          <button className="btn-primary h-12">Cadastrar salário</button>
        </Form>
      ) : (
        <p className="text-sm text-muted">Crie uma conta para cadastrar o salário.</p>
      )}
    </div>
  );

  if (!plan.hasSalary) {
    return (
      <Page>
        <PageHead title="Planejamento" />
        <div className="flex max-w-3xl flex-col gap-4 p-6">
          <p className="text-sm text-muted">
            Escolha qual receita fixa é o seu salário, ou cadastre um. Cada conta passa a ser paga com o último salário
            recebido antes do vencimento.
          </p>
          {setup}
        </div>
      </Page>
    );
  }

  /** passar a conta para outro salário (ou devolver para a data) */
  const move = (l: Cycle['lines'][number]) =>
    l.entryId && l.cents < 0 && salaries.length > 1 && (
      <Dialog title="Pagar com qual salário?" className="btn-icon !size-8" label={<CalendarRange size={15} />}>
          <Form action={doMoveToSalary} className="flex flex-col gap-3">
            <input type="hidden" name="entryId" value={l.entryId} />
            <p className="text-sm text-muted">{l.label}, vence {formatDate(l.date)}</p>
            <select name="salaryEntryId" className="field" defaultValue={l.moved ? (l.salaryEntryId ?? '') : ''}>
              <option value="">Pela data de vencimento</option>
              {salaries.map((s) => (
                <option key={s.id} value={s.id}>Salário de {formatDate(s.date)}</option>
              ))}
            </select>
            <button className="btn-primary">Salvar</button>
        </Form>
      </Dialog>
    );

  const line = (l: Cycle['lines'][number]) => (
    <li key={l.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line py-2.5 text-sm">
      <span className="w-11 shrink-0 text-muted">{short(l.effective)}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{l.label}</span>
        {l.overdue && <span className="block text-xs text-bad">Atrasada, venceu {formatDate(l.date)}</span>}
        {l.moved && <span className="block text-xs text-info">Passada para este salário, vence {formatDate(l.date)}</span>}
        {l.note && <span className="money block text-xs text-muted">{l.note}</span>}
        {l.kind === 'salary' && <span className="block text-xs text-muted">Ainda não caiu</span>}
      </span>
      {move(l)}
      <span className={`money w-28 text-right ${l.cents > 0 ? 'text-good' : ''}`}>
        {l.cents > 0 ? '+' : '-'} {formatBRL(Math.abs(l.cents))}
      </span>
      <span className={`money w-28 text-right font-semibold ${l.balanceCents < 0 ? 'text-bad' : 'text-muted'}`}>
        {formatBRL(l.balanceCents)}
      </span>
    </li>
  );

  const total = (label: string, cents: number, strong = false) => (
    <div className="flex items-baseline justify-between gap-4 text-sm">
      <span className="text-muted">{label}</span>
      <span className={`money ${strong ? `text-lg font-bold ${signClass(cents)}` : ''}`}>{formatBRL(cents)}</span>
    </div>
  );

  return (
    <Page>
      <PageHead title="Planejamento">
        <Dialog title="Salário" label="Trocar salário">
          {setup}
        </Dialog>
      </PageHead>
      <div className="flex flex-col gap-6 p-6">
        <PlanWarnings plan={plan} />

        <section className="rounded-2xl border border-line p-5">
          <h2 className="font-semibold">
            {current!.salary ? `Salário de ${short(current!.salary.date)}` : 'Até o próximo salário'}
            <span className="ml-2 text-sm font-normal text-muted">
              {short(current!.start)} a {short(current!.end)}
            </span>
          </h2>
          <ul className="mt-3 flex flex-col">
            <li className="flex gap-3 border-b border-line py-2.5 text-sm">
              <span className="w-11 shrink-0 text-muted">{short(today)}</span>
              <span className="flex-1">Saldo hoje</span>
              <span className="money w-28 text-right font-semibold">{formatBRL(plan.balanceCents)}</span>
            </li>
            {current!.lines.map(line)}
          </ul>
          {!current!.lines.length && <Empty>Nada a pagar neste ciclo.</Empty>}
          <div className="mt-4 flex flex-col gap-1.5">
            {current!.shortOn && <p className="text-sm text-bad">Em {formatDate(current!.shortOn)} o saldo ficaria negativo.</p>}
            {total('Sobra depois das contas', current!.leftoverCents, true)}
            {current!.reserveCents !== null &&
              total('Sobra se gastar até os limites (estimativa)', current!.leftoverCents - current!.reserveCents)}
            {plan.owedCents > 0 && (
              <p className="money text-xs text-muted">
                Fora da conta: {formatBRL(plan.owedCents)} em reembolsos a receber.
              </p>
            )}
          </div>
        </section>

        {/* cada coluna cresce sozinha ao expandir; em tela estreita as colunas somem e vale a ordem das datas */}
        <div className="grid items-start gap-4 lg:grid-cols-3">
          {[0, 1, 2].map((column) => (
            <div key={column} className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-4">
              {next.map((c, i) => i % 3 === column && (
              <section key={c.start} style={{ order: i }} className="flex flex-col gap-1.5 rounded-2xl border border-line p-5">
                <h2 className="font-semibold">Salário de {short(c.start)}</h2>
                <p className="mb-2 text-xs text-muted">até {short(c.end)}</p>
                {total('Entra', c.incomeCents)}
                {total('Contas', c.expenseCents)}
                {total('Sobra deste salário', c.leftoverCents, true)}
                {c.reserveCents !== null && total('Se gastar até os limites', c.leftoverCents - c.reserveCents)}
                {total('Acumulado na conta', c.accumulatedCents)}
                {c.shortOn && <p className="text-sm text-bad">Negativo em {formatDate(c.shortOn)}.</p>}
                {c.lines.length > 0 && (
                  <details className="mt-2">
                    <summary className="btn-link">{c.lines.length === 1 ? 'Ver 1 lançamento' : `Ver ${c.lines.length} lançamentos`}</summary>
                    <ul className="mt-2 flex flex-col">
                      {c.lines.map((l) => (
                        <li key={l.key} className="flex items-center gap-2 border-b border-line py-1.5 text-xs">
                          <span className="text-muted">{short(l.effective)}</span>
                          <span className="min-w-0 flex-1 truncate" title={l.note}>{l.label}</span>
                          <span className={`money ${l.cents > 0 ? 'text-good' : ''}`}>{formatBRL(l.cents)}</span>
                          {move(l)}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </section>
              ))}
            </div>
          ))}
        </div>
      </div>
    </Page>
  );
}
