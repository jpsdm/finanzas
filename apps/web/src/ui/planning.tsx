import Link from 'next/link';
import { AlertTriangle, ArrowRight, CalendarRange } from 'lucide-react';
import { formatDate } from '@finanzas/core/domain/dates';
import { formatBRL } from '@finanzas/core/domain/money';
import type { Plan } from '@finanzas/core/features/planning';

const short = (date: string) => formatDate(date).slice(0, 5);
export const signClass = (cents: number) => (cents < 0 ? 'text-bad' : 'text-good');

/** Avisos que mudam o quanto dá para confiar no número. */
export function PlanWarnings({ plan }: { plan: Plan }) {
  const current = plan.cycles[0]!;
  return (
    <>
      {current.salary && !current.salary.paid && current.salary.date <= plan.today && (
        <Warning>
          O salário de {short(current.salary.date)} ainda não apareceu no saldo do banco. A sobra já conta com {formatBRL(current.salary.cents)}.
        </Warning>
      )}
      {plan.alreadyInBank > 0 && (
        <Warning>
          {plan.alreadyInBank} {plan.alreadyInBank === 1 ? 'previsto parece' : 'previstos parecem'} já lançado no banco e pode contar em dobro.{' '}
          <Link className="underline" href="/lancamentos?aba=conciliar">
            Conciliar
          </Link>
        </Warning>
      )}
      {plan.lateInvoices.map((i) => (
        <Warning key={`${i.cardId}-${i.month}`}>
          {i.label} venceu em {short(i.date)} com {formatBRL(i.cents)} em aberto e não entra na conta.{' '}
          <Link className="underline" href={`/cartoes/${i.cardId}?mes=${i.month}`}>
            Ver fatura
          </Link>
        </Warning>
      ))}
    </>
  );
}

const Warning = ({ children }: { children: React.ReactNode }) => (
  <p className="money flex items-start gap-2 rounded-xl bg-inset px-3.5 py-2.5 text-sm text-warn">
    <AlertTriangle size={16} className="mt-0.5 shrink-0" />
    <span>{children}</span>
  </p>
);

/** Cartão da Visão geral. */
export function UpcomingSalary({ plan }: { plan: Plan }) {
  const [current, next] = plan.cycles;
  const link = (
    <Link href="/planejamento" className="btn-soft">
      {plan.hasSalary ? 'Ver planejamento' : 'Marcar meu salário'} <ArrowRight size={15} />
    </Link>
  );
  if (!plan.hasSalary) {
    return (
      <section className="card flex flex-wrap items-center gap-4 p-6">
        <CalendarRange size={22} className="text-good" />
        <p className="mr-auto max-w-xl text-sm text-muted">
          Diga qual receita é o seu salário para ver quanto ainda falta pagar e quanto deve sobrar até o próximo.
        </p>
        {link}
      </section>
    );
  }
  return (
    <section className="card flex flex-col gap-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">{next ? `Até o salário de ${short(next.start)}` : `Até ${short(current!.end)}`}</h2>
        {link}
      </div>
      <div className="flex flex-wrap gap-x-12 gap-y-4">
        <div>
          <p className="text-xs text-muted">Sobra depois das contas</p>
          <p className={`money text-2xl font-bold ${signClass(current!.leftoverCents)}`}>{formatBRL(current!.leftoverCents)}</p>
          {current!.reserveCents !== null && (
            <p className="money text-xs text-muted">
              Se gastar até os limites: {formatBRL(current!.leftoverCents - current!.reserveCents)}
            </p>
          )}
        </div>
        <div>
          <p className="text-xs text-muted">{current!.lastDue ? `A pagar até ${short(current!.lastDue)}` : 'A pagar'}</p>
          <p className="money text-2xl font-bold">{formatBRL(current!.expenseCents)}</p>
          <p className="money text-xs text-muted">Saldo hoje: {formatBRL(plan.balanceCents)}</p>
        </div>
        {next && (
          <div>
            <p className="text-xs text-muted">Sobra do salário de {short(next.start)}</p>
            <p className={`money text-2xl font-bold ${signClass(next.leftoverCents)}`}>{formatBRL(next.leftoverCents)}</p>
            <p className="money text-xs text-muted">
              Entra {formatBRL(next.incomeCents)}, contas {formatBRL(next.expenseCents)}
            </p>
          </div>
        )}
      </div>
      {current!.shortOn && (
        <Warning>Em {short(current!.shortOn)} o saldo ficaria negativo.</Warning>
      )}
      <PlanWarnings plan={plan} />
    </section>
  );
}
