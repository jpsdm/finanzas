'use client';

import { useContext, useState, useTransition, type FormEvent } from 'react';
import { Sparkles } from 'lucide-react';
import { applyBudgets, suggestBudget } from '@/app/actions';
import { monthLabel } from '@finanzas/core/domain/dates';
import { formatAmount, formatBRL, parseBRL } from '@finanzas/core/domain/money';
import type { Plan } from '@finanzas/core/features/advisor';
import { Dialog, DialogClose } from './forms';
import { MoneyInput } from './money-input';

type Props = { month: string; incomeCents: number };

function Advisor({ month, incomeCents }: Props) {
  const close = useContext(DialogClose);
  const [unit, setUnit] = useState<'value' | 'percent'>('percent');
  const [plan, setPlan] = useState<Plan | null>(null);
  const [round, setRound] = useState(0);
  const [limits, setLimits] = useState(new Map<number, string>());
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const [applying, setApplying] = useState(false);
  const name = (m: string) => monthLabel(m).split(' ')[0]!.toLowerCase();

  const generate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const text = (key: string) => String(data.get(key) ?? '');
    setError('');
    setApplying(false);
    start(async () => {
      const result = await suggestBudget({
        month,
        basis: text('basis') as 'spending' | 'income',
        unit,
        amount: text('amount'),
        income: text('income'),
        note: text('note'),
      });
      if (!result.plan) return setError(result.error ?? 'Não foi possível gerar');
      setPlan(result.plan);
      setLimits(new Map(result.plan.categories.map((c) => [c.id, formatAmount(c.limitCents)])));
      setRound((n) => n + 1);
    });
  };

  const apply = () => {
    setApplying(true);
    start(async () => {
      const items = [...limits].filter(([id]) => id).map(([categoryId, value]) => ({ categoryId, value }));
      const result = await applyBudgets(month, items);
      if (result.error) setError(result.error);
      else close?.();
    });
  };

  const total = plan ? [...limits.values()].reduce((sum, v) => sum + (v ? parseBRL(v) : 0), 0) : 0;

  return (
    <div className="flex flex-col gap-4 text-sm">
      <form onSubmit={generate} className="flex flex-col gap-3">
        <div className="grid grid-cols-[1fr_6rem] gap-3">
          <label className="label">
            Quero economizar
            {unit === 'value' ? (
              <MoneyInput key="value" name="amount" className="field" required />
            ) : (
              <input key="percent" name="amount" className="field" inputMode="decimal" placeholder="10" required />
            )}
          </label>
          <label className="label">
            Em
            <select className="field" value={unit} onChange={(e) => setUnit(e.target.value as typeof unit)}>
              <option value="percent">%</option>
              <option value="value">R$</option>
            </select>
          </label>
        </div>
        <label className="label">
          Comparando com
          <select name="basis" className="field" defaultValue="spending">
            <option value="spending">o que gastei no mês anterior</option>
            <option value="income">a minha renda do mês</option>
          </select>
        </label>
        <label className="label">
          Renda do mês
          <MoneyInput name="income" className="field" defaultValue={(incomeCents / 100).toFixed(2).replace('.', ',')} />
        </label>
        <label className="label">
          Objetivo ou observação (opcional)
          <input name="note" className="field" maxLength={300} placeholder="Ex.: juntar para uma viagem, não cortar academia" />
        </label>
        <button className={plan ? 'btn' : 'btn-primary'} disabled={pending} data-loading={(pending && !applying) || undefined}>
          {pending && !applying ? 'Analisando…' : plan ? 'Gerar de novo' : 'Gerar sugestão'}
        </button>
      </form>
      {error && <p className="text-bad">{error}</p>}
      {plan && (
        <div className="flex flex-col gap-3 border-t border-line pt-4">
          {plan.summary && <p>{plan.summary}</p>}
          {!plan.feasible && (
            <p className="text-warn">
              A meta não fecha: o que já está gasto ou comprometido impede. Esta é a menor soma possível.
            </p>
          )}
          <p className="text-xs text-muted">
            Base: {plan.outlier ? `mediana dos 3 últimos meses (${name(plan.reference)} ficou fora da curva)` : name(plan.reference)},{' '}
            <span className="money">{formatBRL(plan.baseCents)}</span>. Meta de economia:{' '}
            <span className="money">{formatBRL(plan.savingGoalCents)}</span>.
          </p>
          <ul className="flex flex-col gap-3">
            {plan.categories.map((c) => (
              <li key={`${round}-${c.id}`} className="grid grid-cols-[1fr_8rem] items-center gap-x-3 gap-y-1">
                <div className="min-w-0">
                  <p className="truncate font-medium">{c.name}</p>
                  <p className="money text-xs text-muted">
                    base {formatBRL(c.referenceCents)} · atual {formatBRL(c.currentCents)}
                  </p>
                </div>
                {c.id ? (
                  <MoneyInput
                    aria-label={`Limite de ${c.name}`}
                    className="field !h-10"
                    defaultValue={limits.get(c.id)}
                    onValueChange={(value) => setLimits((old) => new Map(old).set(c.id, value))}
                  />
                ) : (
                  <span className="money text-right text-muted">{formatBRL(c.limitCents)}</span>
                )}
                {c.reason && <p className="col-span-2 text-xs text-muted">{c.reason}</p>}
              </li>
            ))}
          </ul>
          {plan.tips.length > 0 && (
            <ul className="list-disc pl-5 text-muted">
              {plan.tips.map((tip) => (
                <li key={tip}>{tip}</li>
              ))}
            </ul>
          )}
          <p className="flex justify-between border-t border-line pt-3 font-semibold">
            <span>Soma dos limites</span>
            <span className="money">{formatBRL(total)}</span>
          </p>
          <button type="button" className="btn-primary" onClick={apply} disabled={pending} data-loading={(pending && applying) || undefined}>
            Aplicar limites em {name(month)}
          </button>
        </div>
      )}
    </div>
  );
}

export function BudgetAdvisor(props: Props) {
  return (
    <Dialog
      title="Sugestão de limites"
      className="btn-soft"
      label={
        <>
          <Sparkles size={16} /> Sugerir com IA
        </>
      }
    >
      <Advisor {...props} />
    </Dialog>
  );
}
