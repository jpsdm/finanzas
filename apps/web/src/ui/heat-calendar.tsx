'use client';

import { useState } from 'react';
import { formatDate } from '@finanzas/core/domain/dates';
import { formatBRL } from '@finanzas/core/domain/money';
import { HEAT_ALPHA, HEAT_METRICS, heatLevels, heatValue, type DayTotals, type HeatMetric } from '@finanzas/core/features/reports';

const TONE: Record<HeatMetric, string> = { expense: 'var(--color-bad)', income: 'var(--color-good)', count: 'var(--color-info)' };
const WEEK = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

const fill = (metric: HeatMetric, level: number) =>
  level ? `color-mix(in srgb, ${TONE[metric]} ${HEAT_ALPHA[level]! * 100}%, transparent)` : 'var(--color-inset)';
const describe = (value: number, metric: HeatMetric) =>
  metric === 'count' ? `${value} ${value === 1 ? 'movimentação' : 'movimentações'}` : formatBRL(value);

export function HeatCalendar({ days }: { days: DayTotals[] }) {
  const [metric, setMetric] = useState<HeatMetric>('expense');
  const [chosen, setChosen] = useState<string>();
  const values = days.map((d) => heatValue(d, metric));
  const levels = heatLevels(values);
  const total = values.reduce((sum, v) => sum + v, 0);
  const blanks = new Date(`${days[0]!.date}T00:00:00Z`).getUTCDay();
  const top = days
    .map((day, i) => ({ day, value: values[i]! }))
    .filter((x) => x.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, 5);
  const selected = days.find((d) => d.date === chosen) ?? top[0]?.day;

  return (
    <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,40rem)_minmax(0,1fr)]">
      <div>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div role="group" aria-label="O que mostrar" className="flex gap-1 rounded-full bg-inset p-1 text-sm">
            {HEAT_METRICS.map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={metric === id}
                onClick={() => (setMetric(id), setChosen(undefined))}
                className={`cursor-pointer rounded-full px-3 py-1.5 ${metric === id ? 'bg-raised text-ink' : 'text-muted hover:text-ink'}`}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="money text-sm text-muted">{describe(total, metric)} no mês</span>
        </div>

        <div className="grid grid-cols-7 gap-1.5 text-center text-xs text-muted">
          {WEEK.map((name) => (
            <span key={name}>{name}</span>
          ))}
          {Array.from({ length: blanks }, (_, i) => (
            <span key={`b${i}`} />
          ))}
          {days.map((day, i) => (
            <button
              key={day.date}
              type="button"
              onClick={() => setChosen(day.date)}
              aria-pressed={selected?.date === day.date}
              aria-label={`${formatDate(day.date)}: ${describe(values[i]!, metric)}`}
              title={`${formatDate(day.date)}: ${describe(values[i]!, metric)}`}
              style={{ background: fill(metric, levels[i]!) }}
              className={`aspect-square cursor-pointer rounded-lg text-sm sm:aspect-[4/3] ${levels[i] ? 'font-semibold text-ink' : 'text-muted'} ${selected?.date === day.date ? 'ring-2 ring-ink' : 'hover:ring-1 hover:ring-muted'}`}
            >
              {Number(day.date.slice(8))}
            </button>
          ))}
        </div>

        <div className="mt-3 flex items-center justify-end gap-1.5 text-xs text-muted">
          menos
          {[0, 1, 2, 3, 4].map((level) => (
            <span key={level} className="size-4 rounded" style={{ background: fill(metric, level) }} />
          ))}
          mais
        </div>
      </div>

      <div className="flex flex-col gap-6 text-sm">
        {selected ? (
          <section>
            <h2 className="mb-1 font-semibold">{formatDate(selected.date)}</h2>
            {selected.items.map((item) => (
              <div key={item.id} className="flex items-center gap-3 border-b border-line/50 py-2">
                <span className="min-w-0 flex-1 truncate">{item.description}</span>
                {item.outside && <span className="text-xs text-muted">fora do total</span>}
                <span className={`money ${item.outside ? 'text-muted' : item.type === 'expense' ? 'text-bad' : 'text-good'}`}>{formatBRL(item.cents)}</span>
              </div>
            ))}
            {!selected.items.length && <p className="text-muted">Nada neste dia.</p>}
          </section>
        ) : (
          <p className="text-muted">Sem dados neste mês.</p>
        )}
        {top.length > 0 && (
          <section>
            <h2 className="mb-1 font-semibold text-muted">Dias que mais pesaram</h2>
            {top.map(({ day, value }) => (
              <button
                key={day.date}
                type="button"
                onClick={() => setChosen(day.date)}
                className="flex w-full cursor-pointer justify-between border-b border-line/50 py-2 text-left hover:bg-raised/50"
              >
                <span>{formatDate(day.date)}</span>
                <span className="money">{describe(value, metric)}</span>
              </button>
            ))}
          </section>
        )}
      </div>
    </div>
  );
}
