'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';
import { CheckCircle2, Trash2 } from 'lucide-react';
import { removeEntries } from '@/app/actions';
import { formatBRL } from '@finanzas/core/domain/money';
import { Form, Modal } from './forms';

const Context = createContext<{ selected: Set<number>; toggle: (id: number) => void } | null>(null);

export function SelectBox({ id, label }: { id: number; label: string }) {
  const selection = useContext(Context);
  if (!selection) return null;
  return (
    <input
      type="checkbox"
      aria-label={`Selecionar ${label}`}
      checked={selection.selected.has(id)}
      onChange={() => selection.toggle(id)}
      className="size-4 shrink-0 cursor-pointer accent-accent"
    />
  );
}

/**
 * Modo de seleção da lista. Só vale o que está visível: o que saiu da lista sai da seleção,
 * sem remontar as linhas (uma edição aberta não se perde quando o banco sincroniza).
 */
export function Selectable({ items, children }: { items: { id: number; cents: number; series: boolean }[]; children: ReactNode }) {
  const [active, setActive] = useState(false);
  const [marked, setSelected] = useState(new Set<number>());
  const [confirming, setConfirming] = useState(false);

  const change = (next: Set<number>) => {
    setSelected(next);
    setConfirming(false);
  };
  const toggle = (id: number) => {
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    change(next);
  };
  const stop = () => {
    setActive(false);
    change(new Set());
  };
  const visible = items.filter((i) => marked.has(i.id));
  const selected = new Set(visible.map((i) => i.id));
  const count = visible.length;
  const total = visible.reduce((sum, i) => sum + i.cents, 0);
  const all = count > 0 && count === items.length;
  const inSeries = visible.filter((i) => i.series).length;

  return (
    <Context.Provider value={active ? { selected, toggle } : null}>
      <div className="flex min-h-9 flex-wrap items-center justify-end gap-3 pt-2 text-sm">
        {active ? (
          <>
            <label className="mr-auto flex cursor-pointer items-center gap-2 px-1.5">
              <input type="checkbox" className="size-4 accent-accent" checked={all} onChange={() => change(new Set(all ? [] : items.map((i) => i.id)))} />
              Selecionar todos
            </label>
            <span className="text-muted">
              {count} {count === 1 ? 'selecionado' : 'selecionados'}
              {count > 0 && <span className="money">, total {formatBRL(total)}</span>}
            </span>
            <button type="button" className="btn !py-1.5 text-bad disabled:opacity-40" disabled={!count} onClick={() => setConfirming(true)}>
              <Trash2 size={15} /> Excluir
            </button>
            <button type="button" className="cursor-pointer text-muted hover:text-ink" onClick={stop}>
              Cancelar
            </button>
          </>
        ) : (
          <button type="button" className="flex cursor-pointer items-center gap-1.5 font-semibold hover:text-good" onClick={() => setActive(true)}>
            <CheckCircle2 size={15} className="text-good" /> Selecionar
          </button>
        )}
      </div>
      {confirming && count > 0 && (
        <Modal title={`Excluir ${count} ${count === 1 ? 'lançamento' : 'lançamentos'}?`} onClose={() => setConfirming(false)}>
          <Form action={removeEntries} className="flex flex-wrap justify-end gap-2" onSuccess={stop}>
            {[...selected].map((id) => (
              <input key={id} type="hidden" name="id" value={id} />
            ))}
            {inSeries > 0 && (
              <fieldset className="mb-2 flex w-full flex-col gap-2">
                <legend className="mb-2">
                  {inSeries === 1 ? 'Um deles é parcela ou conta fixa.' : `${inSeries} deles são parcelas ou contas fixas.`} O que excluir?
                </legend>
                {[
                  ['one', 'Só o que está marcado'],
                  ['following', 'O marcado e as próximas parcelas'],
                  ['all', 'Todas as parcelas dessas compras'],
                ].map(([value, label]) => (
                  <label key={value} className="flex cursor-pointer items-center gap-2">
                    <input type="radio" name="scope" value={value} defaultChecked={value === 'one'} className="accent-accent" />
                    {label}
                  </label>
                ))}
              </fieldset>
            )}
            <p className="mb-2 w-full text-xs text-muted">
              Não dá para desfazer. Reembolsos ligados a eles também são apagados.
              {inSeries > 0 && ' No cartão, as parcelas já pagas também saem. Ficam as conciliadas, as com reembolso recebido e as já pagas em conta que você não marcou.'}
            </p>
            <button type="button" className="btn" onClick={() => setConfirming(false)}>
              Cancelar
            </button>
            <button className="btn-primary !bg-bad">Excluir</button>
          </Form>
        </Modal>
      )}
      <div
        data-selecting={active || undefined}
        onClick={(event) => {
          // clicar em qualquer ponto da linha marca ou desmarca
          const target = event.target as HTMLElement;
          const row = target.closest<HTMLElement>('[data-entry]');
          if (active && row && target.tagName !== 'INPUT') toggle(Number(row.dataset.entry));
        }}
      >
        {children}
      </div>
    </Context.Provider>
  );
}
