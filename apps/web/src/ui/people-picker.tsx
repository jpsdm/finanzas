'use client';

import { useState } from 'react';
import { Plus, User, X } from 'lucide-react';
import { describeParts, formatBRL, parseBRL, splitCents } from '@finanzas/core/domain/money';
import { allocateShares, planSplit } from '@finanzas/core/domain/rules';
import { MoneyInput } from '@/ui/money-input';
import { doForgetPerson } from '@/app/actions';
import { Modal } from './forms';

type Chosen = { id?: number; name: string; amount: string; forgivenCents?: number; paidCents?: number; cash: string; cover: string };

const cents = (value: string) => {
  try {
    return value.trim() ? parseBRL(value) : 0;
  } catch {
    return 0;
  }
};

/** Pílulas de quem vai te pagar, com o valor de cada um e a sua parte ao vivo. */
export function PeoplePicker({
  people,
  initial,
  totalCents,
  installments = 1,
  cashable,
}: {
  people: { id: number; name: string; hidden?: boolean }[];
  initial: (Chosen & { id: number })[];
  totalCents: number;
  installments?: number;
  cashable: boolean;
}) {
  const [chosen, setChosen] = useState<Chosen[]>(initial);
  const [draft, setDraft] = useState('');
  const [forgetting, setForgetting] = useState<{ id: number; name: string }>();
  const [forgotten, setForgotten] = useState<number[]>([]);
  const [error, setError] = useState('');
  const lower = (s: string) => s.toLocaleLowerCase('pt-BR');

  const add = (text: string) => {
    const names = text.split(/[,;\n]/).map((n) => n.trim()).filter(Boolean);
    setChosen((current) => {
      const next = [...current];
      for (const name of names) {
        const person = people.find((p) => lower(p.name) === lower(name));
        if (!next.some((c) => lower(c.name) === lower(name))) next.push({ id: person?.id, name: person?.name ?? name, amount: '', cash: '', cover: '' });
      }
      return next;
    });
    setDraft('');
  };

  const input = chosen.map((c) => {
    const to = chosen.findIndex((o) => o !== c && o.name === c.cover);
    return { amountCents: cents(c.amount), cashCents: cashable ? cents(c.cash) : 0, paidCents: c.paidCents, cover: to < 0 ? undefined : to };
  });
  // o mesmo cálculo que o servidor faz ao salvar; sem dinheiro serve de referência para o que passou
  const plan = planSplit(totalCents, input);
  const base = planSplit(totalCents, input.map((p) => ({ ...p, cashCents: 0 }))).amounts;
  // o que foi perdoado volta a ser seu
  const mine = totalCents - chosen.reduce((sum, c, i) => sum + Math.max(0, plan.amounts[i]! - (c.forgivenCents ?? 0)), 0);
  const given = (on: number) => plan.cash.filter((c) => c.on === on).reduce((sum, c) => sum + c.cents, 0) + (chosen[on]!.paidCents ?? 0);
  const update = (who: Chosen, change: Partial<Chosen>) => setChosen((all) => all.map((x) => (x === who ? { ...x, ...change } : x)));
  // o mesmo rateio que o servidor faz ao salvar
  const rooms = splitCents(totalCents, installments);
  const parts = installments > 1 && totalCents > 0 && mine >= 0 ? allocateShares(plan.amounts, rooms) : null;
  const mineParts = parts && rooms.map((room, i) => room - parts.reduce((sum, p) => sum + p[i]!, 0));
  const others = people.filter((p) => !p.hidden && !forgotten.includes(p.id) && !chosen.some((c) => c.id === p.id));
  const forget = async (id: number) => {
    setForgetting(undefined);
    const result = await doForgetPerson(id);
    setError(result.error ?? '');
    if (!result.error) setForgotten((all) => [...all, id]);
  };
  const fresh = chosen.filter((c) => !c.id);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-2">
        <input
          name="newPersonDraft"
          aria-label="Nome de quem vai reembolsar"
          className="field !h-10"
          placeholder="Nome (vírgula separa vários)"
          value={draft}
          onChange={(e) => (/[,;\n]/.test(e.target.value) ? add(e.target.value) : setDraft(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && draft.trim()) {
              e.preventDefault();
              add(draft);
            }
          }}
        />
        <button type="button" aria-label="Adicionar pessoa" className="btn-icon" onClick={() => add(draft)}>
          <Plus size={17} />
        </button>
      </div>
      {others.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {others.map((p) => (
            <span key={p.id} className="btn !gap-0 !rounded-full !p-0 text-xs text-muted">
              <button type="button" onClick={() => add(p.name)} className="flex cursor-pointer items-center gap-1.5 py-1 pr-1 pl-3 hover:text-ink">
                {p.name}
                <Plus size={13} />
              </button>
              <button type="button" aria-label={`Excluir ${p.name} das sugestões`} title="Excluir das sugestões" onClick={() => setForgetting(p)} className="cursor-pointer py-1 pr-2.5 pl-1.5 hover:text-bad">
                <X size={13} />
              </button>
            </span>
          ))}
        </div>
      )}
      {error && <p className="text-sm text-bad">{error}</p>}
      {forgetting && (
        <Modal title={`Excluir “${forgetting.name}” das sugestões?`} onClose={() => setForgetting(undefined)}>
          <p className="mb-4 text-muted">Dívidas e reembolsos já registrados continuam. Digitar o nome de novo traz a pessoa de volta.</p>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn" onClick={() => setForgetting(undefined)}>
              Cancelar
            </button>
            <button type="button" className="btn-primary !bg-bad" onClick={() => void forget(forgetting.id)}>
              Excluir
            </button>
          </div>
        </Modal>
      )}
      {chosen.map((c, i) => {
        const suffix = c.id ? `${c.id}` : `new_${fresh.indexOf(c)}`;
        const cash = input[i]!.cashCents;
        const over = cash + (c.paidCents ?? 0) - base[i]!;
        const open = plan.amounts[i]! - given(i);
        return (
        <div key={c.id ?? c.name} className="flex flex-wrap items-center gap-2">
          {c.id ? <input type="hidden" name="person" value={c.id} /> : <input type="hidden" name="newPerson" value={c.name} />}
          <span className="flex min-w-0 items-center gap-2 rounded-full border border-accent bg-accent-soft py-1.5 pr-2 pl-3 text-sm">
            <User size={14} className="shrink-0 text-good" />
            <span className="truncate">{c.name}</span>
            <button
              type="button"
              aria-label={`Remover ${c.name}`}
              className="cursor-pointer text-muted hover:text-ink"
              onClick={() => setChosen(chosen.filter((x) => x !== c))}
            >
              <X size={14} />
            </button>
          </span>
          <MoneyInput
            name={`share_${suffix}`}
            aria-label={`Valor de ${c.name}`}
            className="field !ml-auto !h-10 !w-28"
            placeholder={(plan.amounts[i]! / 100).toFixed(2).replace('.', ',')}
            value={c.amount}
            onValueChange={(amount) => update(c, { amount })}
          />
          {parts && <span className="money w-full text-right text-xs text-muted">{describeParts(parts[i]!)}</span>}
          {cashable && (
            <label className="flex w-full items-center justify-end gap-2 text-xs text-muted">
              Pagou em dinheiro
              <MoneyInput
                name={`cash_${suffix}`}
                aria-label={`Dinheiro de ${c.name}`}
                className="field !h-9 !w-28"
                placeholder="0,00"
                value={c.cash}
                onValueChange={(cash) => update(c, { cash })}
              />
            </label>
          )}
          {cash > 0 && over > 0 && chosen.length > 1 && (
            <label className="flex w-full items-center justify-end gap-2 text-xs text-muted">
              Passou {formatBRL(over)}
              <select name={`cover_${suffix}`} className="field !h-9 !w-56" value={c.cover} onChange={(e) => update(c, { cover: e.target.value })}>
                <option value="">Dividir a diferença com todos</option>
                {chosen.map(
                  (o) =>
                    o !== c && (
                      <option key={o.name} value={o.name}>
                        Foi para inteirar {o.name}
                      </option>
                    ),
                )}
              </select>
            </label>
          )}
          {cashable && given(i) > 0 && (
            <span className={`money w-full text-right text-xs ${open > 0 ? 'text-warn' : 'text-good'}`}>
              Parte de {formatBRL(plan.amounts[i]!)}, {open > 0 ? `faltam ${formatBRL(open)}` : 'quitada'}
            </span>
          )}
        </div>
        );
      })}
      {chosen.length > 0 && (
        <p className="flex justify-between border-t border-line pt-2 text-sm">
          <span className="text-muted">Minha parte</span>
          <strong className={mine < 0 ? 'text-bad' : ''}>{formatBRL(mine)}</strong>
        </p>
      )}
      {plan.error && cashable && <p className="text-sm text-bad">{plan.error}</p>}
      {cashable && chosen.some((c) => cents(c.cash) > 0) && (
        <p className="text-xs text-muted">O valor do lançamento deve ser a conta inteira, incluindo o que foi pago em dinheiro.</p>
      )}
      {chosen.length > 0 && mineParts && <p className="money -mt-2 text-right text-xs text-muted">{describeParts(mineParts)}</p>}
    </div>
  );
}
