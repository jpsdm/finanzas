import { Pencil, Plus } from 'lucide-react';
import { doCopyBudgets, saveBudget } from '@/app/actions';
import { daysInMonth, monthLabel, monthOf } from '@finanzas/core/domain/dates';
import { expectedIncome } from '@finanzas/core/features/advisor';
import { aiSettings } from '@finanzas/core/features/settings';
import { budgetsOf, budgetStatus, lastBudgetMonth } from '@finanzas/core/features/reports';
import { getView, type Search } from '@/features/view';
import { BudgetAdvisor } from '@/ui/budget-advisor';
import { ActionButton, Dialog, Form } from '@/ui/forms';
import { CategoryIcon } from '@/ui/icons';
import { Bar, limitColor, MonthNav, Page, PageHead } from '@/ui/parts';
import { MoneyInput } from '@/ui/money-input';

const number = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2 });

export default async function Budgets({ searchParams }: { searchParams: Search }) {
  const { db, ledger, month, today } = await getView(searchParams);
  const items = await budgetStatus(db, ledger, month);
  const previousMonth = await lastBudgetMonth(db, month);
  const previous = previousMonth ? await budgetsOf(db, previousMonth) : new Map<number, number>();
  const previousName = previousMonth ? monthLabel(previousMonth).split(' ')[0]!.toLowerCase() : '';
  const missing = [...previous.keys()].filter((id) => items.some((i) => i.category.id === id && !i.limitCents)).length;
  const income = month >= monthOf(today) ? await expectedIncome(db, ledger, month, today) : null;
  const limited = items.filter((i) => i.limitCents);
  const limit = limited.reduce((s, i) => s + i.limitCents, 0);
  const spent = limited.reduce((s, i) => s + i.spentCents, 0);
  const todayAt = monthOf(today) === month ? (Number(today.slice(8)) / daysInMonth(month)) * 100 : null;

  return (
    <Page>
      <PageHead title="Limite de gastos">
        <MonthNav month={month} path="/limites" />
        <span className="hidden w-32 lg:block" />
      </PageHead>
      <div className="px-6 py-6">
        <div className="mb-6 flex flex-wrap items-center justify-end gap-3">
          {missing > 0 && (
            <ActionButton action={doCopyBudgets} fields={{ month }} className="btn">
              Copiar limites de {previousName} ({missing})
            </ActionButton>
          )}
          {income !== null && (await aiSettings(db)).budget && <BudgetAdvisor key={month} month={month} incomeCents={income} />}
        </div>        <div className="mb-8 md:px-14">
          <p className="text-center text-sm font-semibold text-bad">despesas</p>
          <p className="money mb-2 text-center text-sm">
            <strong>{number.format(spent / 100)}</strong> <span className="text-muted">de {number.format(limit / 100)}</span>
          </p>
          <div className="relative pt-4">
            {todayAt !== null && (
              <span className="absolute top-0 -translate-x-1/2 rounded border border-line bg-panel px-1.5 text-[10px]" style={{ left: `${todayAt}%` }}>
                Hoje
              </span>
            )}
            <Bar value={spent} max={limit} color={limitColor(spent, limit)} height={44} />
          </div>
        </div>
        {items.map((i) => (
          <div key={i.category.id} className="flex items-center gap-4 py-3 text-sm">
            <CategoryIcon name={i.category.name} icon={i.category.icon} color={i.category.color} />
            <div className="min-w-0 flex-1">
              <div className="mb-1.5 flex justify-between gap-3">
                <span className={`truncate font-medium ${i.limitCents ? '' : 'text-muted'}`}>{i.category.name}</span>
                <span className="money whitespace-nowrap text-muted">
                  <strong className="text-ink">{i.limitCents || i.spentCents ? number.format(i.spentCents / 100) : ''}</strong>
                  {i.limitCents ? ` de ${number.format(i.limitCents / 100)}` : ''}
                </span>
              </div>
              <Bar value={i.spentCents} max={i.limitCents} color={limitColor(i.spentCents, i.limitCents)} height={14} />
            </div>
            <Dialog
              title={`Limite de ${i.category.name}`}
              className="cursor-pointer p-1 text-muted hover:text-ink"
              label={i.limitCents ? <Pencil size={16} /> : <Plus size={18} />}
            >
              <Form action={saveBudget} className="flex flex-col gap-4">
                <input type="hidden" name="categoryId" value={i.category.id} />
                <input type="hidden" name="month" value={month} />
                <label className="label">
                  Limite só neste mês (0 remove)
                  <MoneyInput name="limit" className="field" defaultValue={(i.limitCents / 100).toFixed(2).replace('.', ',')} />
                </label>
                {previous.has(i.category.id) && (
                  <p className="text-xs text-muted">
                    Em {previousName}: <span className="money">{number.format(previous.get(i.category.id)! / 100)}</span>
                  </p>
                )}
                <button className="btn-primary">Salvar</button>
              </Form>
            </Dialog>
          </div>
        ))}
      </div>
    </Page>
  );
}
