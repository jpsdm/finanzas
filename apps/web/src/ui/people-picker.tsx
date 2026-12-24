'use client';

import { useState } from 'react';
import { Plus, User, X } from 'lucide-react';
import { describeParts, formatBRL, parseBRL, splitCents } from '@finanzas/core/domain/money';
import { allocateShares } from '@finanzas/core/domain/rules';
import { MoneyInput } from '@/ui/money-input';
import { doForgetPerson } from '@/app/actions';
import { Modal } from './forms';

type Chosen = { id?: number; name: string; amount: string; forgivenCents?: number };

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
}: {
  people: { id: number; name: string; hidden?: boolean }[];
  initial: { id: number; name: string; amount: string; forgivenCents: number }[];
  totalCents: number;
  installments?: number;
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
        if (!next.some((c) => lower(c.name) === lower(name))) next.push({ id: person?.id, name: person?.name ?? name, amount: '' });
      }
      return next;
    });
    setDraft('');
  };

  const equal = Math.floor(totalCents / (chosen.length + 1));
  // o que foi perdoado volta a ser seu
  const mine = totalCents - chosen.reduce((sum, c) => sum + Math.max(0, (cents(c.amount) || equal) - (c.forgivenCents ?? 0)), 0);
  // o mesmo rateio que o servidor faz ao salvar
  const rooms = splitCents(totalCents, installments);
  const parts = installments > 1 && totalCents > 0 && mine >= 0 ? allocateShares(chosen.map((c) => cents(c.amount) || equal), rooms) : null;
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
      {chosen.map((c) => (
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
            name={c.id ? `share_${c.id}` : `share_new_${fresh.indexOf(c)}`}
            aria-label={`Valor de ${c.name}`}
            className="field !ml-auto !h-10 !w-28"
            placeholder={(equal / 100).toFixed(2).replace('.', ',')}
            value={c.amount}
            onValueChange={(amount) => setChosen(chosen.map((x) => (x === c ? { ...x, amount } : x)))}
          />
          {parts && <span className="money w-full text-right text-xs text-muted">{describeParts(parts[chosen.indexOf(c)]!)}</span>}
        </div>
      ))}
      {chosen.length > 0 && (
        <p className="flex justify-between border-t border-line pt-2 text-sm">
          <span className="text-muted">Minha parte</span>
          <strong className={mine < 0 ? 'text-bad' : ''}>{formatBRL(mine)}</strong>
        </p>
      )}
      {chosen.length > 0 && mineParts && <p className="money -mt-2 text-right text-xs text-muted">{describeParts(mineParts)}</p>}
    </div>
  );
}
