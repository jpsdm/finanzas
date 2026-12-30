'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Clock, Search, Sparkles, X } from 'lucide-react';
import { doReceive, doReconcile } from '@/app/actions';
import { formatDate } from '@finanzas/core/domain/dates';
import { formatBRL } from '@finanzas/core/domain/money';
import { Form, DialogClose } from './forms';
import { DateInput } from '@/ui/date-input';

export type Candidate = { id: number; description: string; date: string; cents: number; account: string };
export type Planned = {
  key: string;
  kind: 'entry' | 'share';
  id: number;
  title: string;
  date: string;
  cents: number;
  note: string;
  icon: ReactNode;
  suggestion?: number;
  /** chave da lista de candidatos, compartilhada entre as linhas */
  pool: string;
  scores?: Record<number, number>;
  /** quem mais deve na mesma compra e pode ter sido inteirado */
  covers?: { personId: number; name: string; openCents: number }[];
};

const plain = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

function Picker({ item, candidates, onClose }: { item: Planned; candidates: Candidate[]; onClose: () => void }) {
  const score = (c: Candidate) => (c.id === item.suggestion ? 1000 : (item.scores?.[c.id] ?? 0));
  const ref = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [order, setOrder] = useState<'match' | 'date' | 'value'>('match');
  const [selected, setSelected] = useState(item.suggestion ?? 0);
  useEffect(() => {
    ref.current?.showModal();
    search.current?.focus();
  }, []);

  // "99.9", "99,90" e "R$ 99,90" acham o mesmo valor
  const digits = query.replace(/r\$|\s/gi, '').replace(/\.(?=\d{1,2}$)/, ',').replace(/\./g, '');
  const asValue = /^\d+(,\d{0,2})?$/.test(digits) ? digits : null;
  const list = candidates
    .filter((c) => !from || c.date >= from)
    .filter((c) => !to || c.date <= to)
    .filter((c) => !query || plain(c.description).includes(plain(query)) || (asValue && (c.cents / 100).toFixed(2).replace('.', ',').startsWith(asValue)))
    .sort((a, b) =>
      order === 'date'
        ? b.date.localeCompare(a.date)
        : order === 'value'
          ? b.cents - a.cents
          : score(b) - score(a) || Math.abs(a.cents - item.cents) - Math.abs(b.cents - item.cents) || b.date.localeCompare(a.date),
    );
  const chosen = candidates.find((c) => c.id === selected);
  const difference = (c: Candidate) =>
    c.cents === item.cents ? 'mesmo valor' : `${formatBRL(Math.abs(c.cents - item.cents))} a ${c.cents > item.cents ? 'mais' : 'menos'}`;
  const share = item.kind === 'share';

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      className="max-h-[94vh] w-[min(64rem,96vw)] overflow-y-auto rounded-3xl border border-line bg-panel p-0 text-left md:h-[min(46rem,92vh)] md:overflow-hidden"
    >
      <div className="grid md:h-full md:grid-cols-[21rem_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)]">
        <aside className="flex flex-col gap-5 border-b border-line p-6 md:overflow-y-auto md:border-r md:border-b-0">
          <h2 className="text-lg font-semibold">{share ? 'Receber reembolso' : 'Conciliar previsto'}</h2>
          <div className="flex items-center gap-3 rounded-xl border border-line p-3 text-sm">
            {item.icon}
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 font-medium break-words">{item.title}</p>
              <p className="text-xs text-muted">{formatDate(item.date)}</p>
              <p className="text-xs text-muted">{item.note}</p>
            </div>
            <strong className="money">{formatBRL(item.cents)}</strong>
          </div>
          <div className="rounded-xl border border-dashed border-line p-3 text-sm">
            {chosen ? (
              <>
                <p className="font-medium">{chosen.description}</p>
                <p className="text-xs text-muted">
                  {formatDate(chosen.date)}, {chosen.account}
                </p>
                <p className="money mt-1 font-semibold">{formatBRL(chosen.cents)}</p>
                <p className="text-xs text-warn">{difference(chosen)}</p>
                <p className="mt-2 text-xs text-muted">
                  {!share
                    ? 'A data e o valor passam a ser os do banco.'
                    : chosen.cents >= item.cents
                      ? 'Quita esta dívida. O que sobrar fica disponível ou inteira a parte de outra pessoa.'
                      : 'Pagamento parcial: o restante continua a receber.'}
                </p>
              </>
            ) : (
              <p className="text-muted">Escolha um lançamento do banco para comparar.</p>
            )}
          </div>
          <Form action={share ? doReceive : doReconcile} className="mt-auto flex flex-col-reverse gap-2">
            <input type="hidden" name={share ? 'shareId' : 'entryId'} value={item.id} />
            <input type="hidden" name={share ? 'incomeEntryId' : 'bankTransactionId'} value={selected || ''} />
            {share && chosen && chosen.cents < item.cents && (
              // a ordem é invertida no celular: fica logo acima dos botões nas duas
              <label className="label order-last mb-1 md:order-none">
                Faltam {formatBRL(item.cents - chosen.cents)}
                <select name="rest" className="field" defaultValue="keep">
                  <option value="keep">Continua devendo</option>
                  <option value="forgive">Vira despesa minha</option>
                </select>
              </label>
            )}
            {share && chosen && chosen.cents > item.cents && Boolean(item.covers?.length) && (
              <label className="label order-last mb-1 md:order-none">
                Sobraram {formatBRL(chosen.cents - item.cents)}
                <select name="cover" className="field" defaultValue="">
                  <option value="">Deixar disponível</option>
                  {item.covers!.map((c) => (
                    <option key={c.personId} value={c.personId}>
                      Foi para inteirar {c.name} (deve {formatBRL(c.openCents)})
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button type="button" className="btn" onClick={onClose}>
              Cancelar
            </button>
            <button className="btn-primary disabled:cursor-not-allowed disabled:opacity-40" disabled={!chosen}>
              Usar este lançamento
            </button>
          </Form>
        </aside>

        <section className="flex min-w-0 flex-col p-6 md:min-h-0">
          <div className="mb-4 flex items-center gap-3">
            <span className="field flex items-center gap-2 focus-within:border-accent">
              <Search size={16} className="text-muted" />
              <input
                ref={search}
                aria-label="Buscar por descrição ou valor"
                placeholder="Buscar por descrição ou valor"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="min-w-0 flex-1 bg-transparent outline-none"
              />
            </span>
            <button type="button" onClick={onClose} aria-label="Fechar" className="cursor-pointer text-muted">
              <X size={18} />
            </button>
          </div>
          <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-muted">
            De
            <DateInput aria-label="De" value={from} onChange={setFrom} className="!h-10" wrapperClass="w-40" />
            até
            <DateInput aria-label="Até" value={to} onChange={setTo} className="!h-10" wrapperClass="w-40" />
            <select aria-label="Ordenar" value={order} onChange={(e) => setOrder(e.target.value as typeof order)} className="field !ml-auto !h-10 !w-48">
              <option value="match">Mais parecidos</option>
              <option value="date">Mais recentes</option>
              <option value="value">Maior valor</option>
            </select>
          </div>
          <ul className="flex flex-col gap-1.5 md:min-h-0 md:flex-1 md:overflow-y-auto md:pr-2">
            {list.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  aria-pressed={c.id === selected}
                  onClick={() => setSelected(c.id)}
                  className={`flex w-full cursor-pointer items-center gap-4 rounded-xl border px-4 py-3.5 text-left text-sm ${c.id === selected ? 'border-accent bg-accent-soft' : 'border-line hover:bg-raised'}`}
                >
                  <span className="money w-[4.5rem] shrink-0 text-xs text-muted">{formatDate(c.date)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 leading-snug break-words">
                      {c.description}
                      {c.id === item.suggestion && <Sparkles size={12} className="ml-1.5 inline text-good" aria-label="Sugerido" />}
                    </span>
                    <span className="money mt-1 block truncate text-xs text-muted">
                      {c.account}, {difference(c)}
                    </span>
                  </span>
                  <span className="money shrink-0 font-medium">{formatBRL(c.cents)}</span>
                </button>
              </li>
            ))}
            {!list.length && <li className="py-8 text-center text-sm text-muted">Nenhum lançamento encontrado.</li>}
          </ul>
        </section>
      </div>
    </dialog>
  );
}

export function ReconcileList({ items, pools }: { items: Planned[]; pools: Record<string, Candidate[]> }) {
  const [open, setOpen] = useState<string | null>(null);
  const item = items.find((i) => i.key === open);
  return (
    <>
      {items.map((i) => (
        <div key={i.key} className="mb-3 grid items-center gap-3 md:grid-cols-[1fr_auto_1fr]">
          <div className="flex items-center gap-3 rounded-xl border border-line p-3 text-sm">
            {i.icon}
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{i.title}</p>
              <p className="truncate text-xs text-muted">
                {formatDate(i.date)}, {i.note}
              </p>
            </div>
            <span className="money">{formatBRL(i.cents)}</span>
          </div>
          <Clock size={16} className="hidden text-muted md:block" />
          <button
            type="button"
            onClick={() => setOpen(i.key)}
            className="min-h-16 cursor-pointer rounded-xl border border-dashed border-line p-3 text-center text-sm text-muted hover:border-accent hover:text-ink"
          >
            {i.suggestion ? (
              <span className="flex items-center justify-center gap-2 text-good">
                <Sparkles size={14} /> Ver sugestão de conciliação
              </span>
            ) : pools[i.pool]?.length ? (
              'Escolher lançamento do banco'
            ) : (
              'Aguardando lançamento…'
            )}
          </button>
        </div>
      ))}
      {item && (
        <DialogClose.Provider value={() => setOpen(null)}>
          <Picker key={item.key} item={item} candidates={pools[item.pool] ?? []} onClose={() => setOpen(null)} />
        </DialogClose.Provider>
      )}
    </>
  );
}
