'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Check, MessageSquare, Pencil, Plus, Repeat, Tag, Trash2, Users } from 'lucide-react';
import { doCreateCategory, removeEntry, saveEntry, doUnmarkTransfer } from '@/app/actions';
import { describeParts, parseBRL, splitCents } from '@finanzas/core/domain/money';
import type { FormOptions } from '@/features/view';
import { BankLogo } from './bank-logo';
import { Combobox } from './combobox';
import { ActionButton, Dialog, Form, Modal } from './forms';
import { CategoryIcon } from './icons';
import { PeoplePicker } from './people-picker';
import { TagPicker } from './tag-picker';
import { MoneyInput } from '@/ui/money-input';
import { DateInput } from '@/ui/date-input';

export type EditingEntry = {
  id: number;
  type: 'expense' | 'income' | 'transfer';
  description: string;
  amountCents: number;
  date: string;
  accountId: number;
  toAccountId?: number | null;
  categoryId: number | null;
  paid: boolean;
  notes: string | null;
  invoiceMonth: string | null;
  series: boolean;
  installmentNumber?: number | null;
  installmentTotal?: number | null;
  tagIds: number[];
  shares: { personId: number; amountCents: number; forgivenCents: number; cashCents: number; paidCents: number; coverId?: number }[];
};

const TYPES = [
  ['expense', 'Despesa'],
  ['income', 'Receita'],
  ['transfer', 'Transferência'],
] as const;

type Section = 'repeat' | 'split' | 'notes' | 'tags';

const asInput = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');

function Money({ name, label, defaultValue, required, onChange }: { name: string; label: string; defaultValue?: string; required?: boolean; onChange?: (value: string) => void }) {
  return (
    <label className="label">
      {label}
      <span className="field flex items-center gap-2 focus-within:border-accent">
        <span className="text-muted">R$</span>
        <MoneyInput
          name={name}
          required={required}
          defaultValue={defaultValue}
          onValueChange={onChange}
          className="min-w-0 flex-1 bg-transparent outline-none"
        />
      </span>
    </label>
  );
}

function Fields({ options, entry, defaults }: { options: FormOptions; entry?: EditingEntry; defaults?: { accountId?: number } }) {
  const formId = useId();
  const [type, setType] = useState(entry?.type ?? 'expense');
  const [accountId, setAccountId] = useState(entry?.accountId ?? defaults?.accountId ?? options.accounts[0]?.id ?? 0);
  const [toAccountId, setToAccountId] = useState(entry?.toAccountId ?? 0);
  const [categoryId, setCategoryId] = useState(entry?.categoryId ?? 0);
  const [categoryError, setCategoryError] = useState('');
  const [creating, setCreating] = useState(false);
  const [mode, setMode] = useState('once');
  const [installments, setInstallments] = useState('2');
  const [amount, setAmount] = useState(entry ? asInput(entry.amountCents) : '');
  const [description, setDescription] = useState(entry?.description ?? '');
  const [hint, setHint] = useState<'' | 'history' | 'ai'>('');
  const [touched, setTouched] = useState(false);
  const request = useRef<AbortController | null>(null);
  const pause = useRef<ReturnType<typeof setTimeout>>(undefined);
  const scope = useRef<HTMLInputElement>(null);
  const [asking, setAsking] = useState<'save' | 'delete' | null>(null);
  const [open, setOpen] = useState<Section[]>([
    ...(entry?.shares.length ? (['split'] as const) : []),
    ...(entry?.notes ? (['notes'] as const) : []),
    ...(entry?.tagIds.length ? (['tags'] as const) : []),
  ]);
  const isCard = options.accounts.find((a) => a.id === accountId)?.kind === 'card';
  const destinations = options.accounts.filter((a) => a.id !== accountId);
  const destination = destinations.find((a) => a.id === toAccountId) ?? (entry ? undefined : destinations[0]);

  // categoria sugerida pelo nome; a IA só entra quando você sai do campo
  const suggest = async (ai: boolean) => {
    if (entry || touched || type === 'transfer') return;
    request.current?.abort();
    const current = (request.current = new AbortController());
    try {
      const res = await fetch('/api/categoria', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ description, type, ai }),
        signal: current.signal,
      });
      const found = (await res.json()) as { categoryId?: number; source?: 'history' | 'ai' };
      if (current.signal.aborted) return;
      setCategoryId(found.categoryId ?? 0);
      setHint(found.source ?? '');
    } catch {
      // sem sugestão: você escolhe
    }
  };
  useEffect(() => {
    if (description.trim().length < 3) return;
    pause.current = setTimeout(() => void suggest(false), 400);
    return () => clearTimeout(pause.current);
  }, [description, type]);
  const totalCents = (() => {
    try {
      return amount ? parseBRL(amount) : 0;
    } catch {
      return 0;
    }
  })();
  const count = mode === 'installments' ? Math.min(120, Math.max(1, Math.trunc(Number(installments)) || 1)) : 1;
  if (!options.accounts.length) {
    return <p className="text-sm text-muted">Cadastre uma conta ou um cartão antes de lançar.</p>;
  }

  const accountOptions = (list: FormOptions['accounts']) =>
    list.map((a) => ({ value: a.id, label: a.name, icon: <BankLogo {...a.logo} size={22} connected={false} square={a.kind === 'card'} /> }));
  const chooseCategory = (id: number) => {
    request.current?.abort();
    setCategoryId(id);
    setTouched(true);
    setHint('');
  };
  const categoryOptions = [    { value: 0, label: 'Sem categoria', icon: <CategoryIcon size={22} /> },
    ...options.categories
      .filter((c) => c.type === type)
      .map((c) => ({ value: c.id, label: c.name, icon: <CategoryIcon name={c.name} icon={c.icon} color={c.color} size={22} /> })),
  ];

  const toggle = (section: Section) =>
    setOpen(open.includes(section) ? open.filter((x) => x !== section) : [...open, section]);
  const sections = [
    !entry && (['repeat', 'Repetir ou parcelar', Repeat, mode !== 'once'] as const),
    type === 'expense' && (['split', 'Dividir e reembolsar', Users, Boolean(entry?.shares.length)] as const),
    ['notes', 'Observação', MessageSquare, Boolean(entry?.notes)] as const,
    ['tags', 'Tags', Tag, Boolean(entry?.tagIds.length)] as const,
  ].filter((x) => !!x);
  // as seções fechadas continuam no formulário: o que não é enviado seria apagado
  const hidden = (section: Section) => (open.includes(section) ? '' : 'hidden');
  const saveScope = (value: string) => {
    scope.current!.value = value;
    (document.getElementById(formId) as HTMLFormElement).requestSubmit();
    scope.current!.value = '';
    setAsking(null);
  };
  const scopes = [
    ['one', 'Só esta'],
    ['following', 'Esta e as próximas'],
    ['all', 'Todas'],
  ] as const;

  return (
    <>
      <Form
        id={formId}
        action={saveEntry}
        className="flex flex-col gap-4"
        // numa série, salvar primeiro pergunta o que atualizar
        beforeSubmit={() => {
          if (!entry?.series || scope.current?.value) return true;
          setAsking('save');
          return false;
        }}
      >
        {entry?.series && <input ref={scope} type="hidden" name="scope" defaultValue="" />}
        {entry && <input type="hidden" name="id" value={entry.id} />}
        <input type="hidden" name="type" value={type} />
        {!entry && (
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-inset p-1">
            {TYPES.map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={type === value}
                onClick={() => {
                  setType(value);
                  setCategoryId(0);
                  setHint('');
                  setTouched(false);
                }}
                className={`cursor-pointer rounded-lg py-2 text-sm font-medium ${type === value ? 'bg-raised' : 'text-muted hover:text-ink'}`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <label className="label">
          Descrição
          <input
            name="description"
            className="field"
            required
            placeholder="Adicione uma descrição para o lançamento"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            onBlur={() => {
              if (description.trim().length < 3) return;
              // a busca só no histórico, ainda pendente, não pode cancelar esta
              clearTimeout(pause.current);
              void suggest(true);
            }}
          />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <Money name="amount" label={mode === 'installments' ? 'Valor total' : 'Valor'} required defaultValue={amount} onChange={setAmount} />
          <label className="label">
            Data
            <DateInput name="date" required defaultValue={entry?.date ?? options.today} />
          </label>
        </div>
        {!isCard && (
          <label className="flex items-center gap-3 text-sm font-medium">
            {/* despesa nova nasce em aberto; `key` reaplica o padrão ao trocar de aba */}
            <input key={type} type="checkbox" name="paid" className="switch" defaultChecked={entry ? entry.paid : type !== 'expense'} />
            {type === 'income' ? 'Lançamento recebido' : 'Lançamento pago'}
          </label>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Combobox
            name="accountId"
            label={type === 'transfer' ? 'De' : 'Conta/Cartão'}
            placeholder="Buscar contas e cartões"
            options={accountOptions(options.accounts)}
            value={accountId}
            onChange={(v) => setAccountId(Number(v))}
          />
          {type === 'transfer' ? (
            <Combobox
              name="toAccountId"
              label="Para"
              placeholder="Buscar destino"
              options={accountOptions(destinations)}
              value={destination?.id ?? 0}
              onChange={(v) => setToAccountId(Number(v))}
            />
          ) : (
            <Combobox
              name="categoryId"
              label="Categoria"
              placeholder="Buscar categoria"
              options={categoryOptions}
              value={categoryId}
              onChange={(v) => chooseCategory(Number(v))}
              busy={creating}
              onCreate={async (name) => {
                setCreating(true);
                const result = await doCreateCategory(name, type === 'income' ? 'income' : 'expense').finally(() => setCreating(false));
                setCategoryError(result.error ?? '');
                if (result.id) chooseCategory(result.id);
              }}
            />
          )}
        </div>
        {touched && <input type="hidden" name="categoryTouched" value="1" />}
        {categoryError && <p className="-mt-2 text-xs text-bad">{categoryError}</p>}
        {hint && (
          <>
            <input type="hidden" name="categoryHint" value={hint} />
            <p className="-mt-2 text-xs text-muted">Categoria sugerida {hint === 'ai' ? 'pela IA' : 'pelo seu histórico'}. Troque se quiser.</p>
          </>
        )}
        {entry && (type === 'transfer' ? destination?.kind === 'card' : isCard) && (
          <label className="label">
            {type === 'transfer' ? 'Fatura paga' : 'Fatura'}
            <input name="invoiceMonth" type="month" className="field" defaultValue={entry.invoiceMonth ?? ''} />
          </label>
        )}

        <div className="flex justify-evenly border-b border-line pt-1 pb-4">
          {sections.map(([section, label, Icon, used]) => (
            <button
              key={section}
              type="button"
              title={label}
              aria-label={label}
              aria-expanded={open.includes(section)}
              onClick={() => toggle(section)}
              className={`btn-icon !size-12 !rounded-full ${open.includes(section) || used ? '!border-accent !text-good' : ''}`}
            >
              <Icon size={18} />
            </button>
          ))}
        </div>

        {!entry && (
          <div className={`grid grid-cols-2 gap-3 ${hidden('repeat')}`}>
            <label className="label">
              Frequência
              <select name="mode" className="field" value={mode} onChange={(e) => setMode(e.target.value)}>
                <option value="once">Única</option>
                <option value="installments">Parcelada</option>
                <option value="repeat">Conta fixa</option>
              </select>
            </label>
            {mode === 'installments' && (
              <label className="label">
                Parcelas
                <input name="installments" type="number" min={2} max={120} value={installments} onChange={(e) => setInstallments(e.target.value)} className="field" />
              </label>
            )}
            {count > 1 && totalCents > 0 && (
              <p className="money col-span-2 -mt-1 text-sm text-good" aria-live="polite">
                {describeParts(splitCents(totalCents, count))}
              </p>
            )}
            {mode === 'repeat' && (
              <>
                <label className="label">
                  Repete
                  <select name="frequency" className="field" defaultValue="monthly">
                    <option value="monthly">Todo mês</option>
                    <option value="weekly">Toda semana</option>
                    <option value="yearly">Todo ano</option>
                  </select>
                </label>
                <label className="label">
                  Até (opcional)
                  <DateInput name="repeatUntil" />
                </label>
              </>
            )}
          </div>
        )}
        {type === 'expense' && (
          <div className={`rounded-xl bg-inset p-3 ${hidden('split')}`}>
            <p className="mb-3 text-xs text-muted">
              Adicione quem vai te pagar. Sem valor, divide igualmente. Cada parte fica em “Para conciliar” até o dinheiro cair.
            </p>
            {entry?.installmentTotal ? (
              <p className="mb-3 text-xs text-warn">
                Valores só da parcela {entry.installmentNumber}/{entry.installmentTotal}. Para dividir a compra toda, salve escolhendo “Todas”.
              </p>
            ) : null}
            <PeoplePicker
              people={options.people}
              totalCents={totalCents}
              installments={count}
              // numa série o dinheiro é lançado em Reembolsos
              cashable={entry ? !entry.series : mode !== 'repeat'}
              initial={(entry?.shares ?? []).map((share) => ({
                id: share.personId,
                name: options.people.find((p) => p.id === share.personId)?.name ?? '',
                amount: share.amountCents ? asInput(share.amountCents) : '',
                forgivenCents: share.forgivenCents,
                paidCents: share.paidCents,
                cash: share.cashCents ? asInput(share.cashCents) : '',
                cover: options.people.find((p) => p.id === share.coverId)?.name ?? '',
              }))}
            />
          </div>
        )}
        <label className={`label ${hidden('notes')}`}>
          Observação
          <input name="notes" className="field" defaultValue={entry?.notes ?? ''} />
        </label>
        <div className={hidden('tags')}>
          <TagPicker tags={options.tags} initial={entry?.tagIds ?? []} />
        </div>
      </Form>
      {asking && entry && (
        <Modal title={asking === 'save' ? 'Salvar em quais lançamentos?' : 'Excluir quais lançamentos?'} onClose={() => setAsking(null)}>
          <div className="flex flex-col gap-2">
            {scopes.map(([value, label]) =>
              asking === 'save' ? (
                <button key={value} type="button" className="btn" onClick={() => saveScope(value)}>
                  {label}
                </button>
              ) : (
                <ActionButton key={value} action={removeEntry} fields={{ id: entry.id, scope: value }} className="btn w-full">
                  {label}
                </ActionButton>
              ),
            )}
            <p className="text-xs text-muted">
              Em lote, o que está conciliado ou com reembolso recebido não muda.
              {asking === 'save' ? ' A divisão vale também para parcelas já pagas.' : ' Não dá para desfazer.'}
            </p>
            <button type="button" className="cursor-pointer text-muted" onClick={() => setAsking(null)}>
              Cancelar
            </button>
          </div>
        </Modal>
      )}
      {entry?.type === 'transfer' && (
        <div className="mt-4 text-center">
          <ActionButton
            action={doUnmarkTransfer}
            fields={{ id: entry.id }}
            title="Voltar a ser despesa"
            confirm="Deixa de ser transferência ou pagamento de fatura e volta a contar como despesa."
            confirmLabel="Voltar a ser despesa"
          >
            Não é transferência nem pagamento de fatura
          </ActionButton>
        </div>
      )}
      <div className="mt-5 flex items-center justify-center gap-6">
        {entry &&
          (entry.series ? (
            <button type="button" title="Excluir lançamento" aria-label="Excluir lançamento" className="btn-icon !size-11 !rounded-full" onClick={() => setAsking('delete')}>
              <Trash2 size={17} />
            </button>
          ) : (
            <ActionButton
              action={removeEntry}
              fields={{ id: entry.id }}
              className="btn-icon !size-11 !rounded-full"
              title="Excluir lançamento"
              confirm="Este lançamento será excluído. Não dá para desfazer."
            >
              <Trash2 size={17} />
            </ActionButton>
          ))}
        <button form={formId} title="Salvar" aria-label="Salvar" className="btn-primary !size-16 !rounded-full !p-0">
          <Check size={28} />
        </button>
        {entry && <span className="size-11" />}
      </div>
    </>
  );
}

export function NewEntry({ options, accountId, className = 'btn-light', iconOnly }: { options: FormOptions; accountId?: number; className?: string; iconOnly?: boolean }) {
  return (
    <Dialog
      title="Novo lançamento"
      className={className}
      label={
        <>
          <Plus size={17} /> {!iconOnly && 'Lançamento'}
        </>
      }
    >
      <Fields options={options} defaults={{ accountId }} />
    </Dialog>
  );
}

export function EditEntry({ options, entry }: { options: FormOptions; entry: EditingEntry }) {
  return (
    <Dialog
      title="Editar lançamento"
      className="row-action cursor-pointer text-muted opacity-0 group-hover:opacity-100 focus-visible:opacity-100 max-md:opacity-100 hover:text-ink"
      label={<Pencil size={15} />}
    >
      <Fields key={entry.type} options={options} entry={entry} />
    </Dialog>
  );
}
