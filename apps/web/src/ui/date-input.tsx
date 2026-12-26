'use client';

import { useEffect, useRef, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { addDays, addMonths, calendarDays, formatDate, maskDate, monthLabel, monthOf, parseDate, today } from '@finanzas/core/domain/dates';

const WEEK = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
const show = (iso: string) => (iso ? formatDate(iso) : '');

/**
 * Campo de data: digita-se em dd/mm/aaaa ou escolhe-se no calendário, um acompanhando o outro.
 * No formulário envia 'aaaa-mm-dd', como o campo nativo.
 */
export function DateInput({
  name,
  value,
  defaultValue = '',
  onChange,
  required,
  autoFocus,
  className = '',
  wrapperClass = '',
  'aria-label': label,
}: {
  name?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (iso: string) => void;
  required?: boolean;
  autoFocus?: boolean;
  className?: string;
  wrapperClass?: string;
  'aria-label'?: string;
}) {
  const [text, setText] = useState(show(value ?? defaultValue));
  const [seen, setSeen] = useState(value);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(monthOf(value || defaultValue || today()));
  const input = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const iso = parseDate(text) ?? '';

  // valor trocado por fora (modo controlado): o texto e o mês acompanham
  if (value !== seen) {
    setSeen(value);
    if ((value ?? '') !== iso) {
      setText(show(value ?? ''));
      if (value) setView(monthOf(value));
    }
  }

  useEffect(() => {
    input.current?.setCustomValidity(text && !iso ? 'Data inválida. Use dd/mm/aaaa.' : '');
  }, [text, iso]);

  useEffect(() => {
    const form = input.current?.form;
    const reset = () => setText(show(defaultValue));
    form?.addEventListener('reset', reset);
    return () => form?.removeEventListener('reset', reset);
  }, [defaultValue]);

  // fica na camada de cima: não é cortado por diálogos nem por áreas com rolagem
  useEffect(() => {
    const box = panel.current;
    if (!open || !box) return;
    box.showPopover();
    const place = () => {
      const at = input.current!.getBoundingClientRect();
      const below = at.bottom + 6 + box.offsetHeight <= innerHeight;
      box.style.top = `${below ? at.bottom + 6 : Math.max(8, at.top - box.offsetHeight - 6)}px`;
      box.style.left = `${Math.max(8, Math.min(at.left, innerWidth - box.offsetWidth - 8))}px`;
    };
    place();
    addEventListener('scroll', place, true);
    addEventListener('resize', place);
    return () => {
      removeEventListener('scroll', place, true);
      removeEventListener('resize', place);
      if (box.matches(':popover-open')) box.hidePopover();
    };
  }, [open]);

  function type(next: string) {
    const masked = maskDate(next);
    const parsed = parseDate(masked);
    // com dois dígitos de ano ainda pode vir o resto: só vale ao sair do campo
    const complete = parsed && masked.length === 10 ? parsed : null;
    setText(masked);
    setOpen(true);
    if (complete) setView(monthOf(complete));
    else {
      const month = /^\d{2}\/(0[1-9]|1[0-2])/.exec(masked)?.[1];
      if (month) setView(`${view.slice(0, 4)}-${month}`);
    }
    onChange?.(complete ?? '');
  }

  function pick(date: string) {
    setText(formatDate(date));
    setView(monthOf(date));
    onChange?.(date);
    setOpen(false);
  }

  function leave() {
    setOpen(false);
    if (iso && text.length < 10) {
      setText(formatDate(iso));
      onChange?.(iso);
    }
  }

  const arrow = (title: string, months: number, Icon: typeof ChevronLeft) => (
    <button type="button" aria-label={title} title={title} className="cursor-pointer rounded-lg p-1.5 text-muted hover:bg-raised hover:text-ink" onClick={() => setView(addMonths(view, months))}>
      <Icon size={16} />
    </button>
  );
  const now = today();

  return (
    <div
      className={`relative ${wrapperClass}`}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && leave()}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return;
        // fecha só o calendário, não o diálogo em volta
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }}
    >
      <input
        ref={input}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="dd/mm/aaaa"
        aria-label={label}
        required={required}
        autoFocus={autoFocus}
        className={`field !pr-10 ${className}`}
        value={text}
        onChange={(e) => type(e.target.value)}
        onClick={() => setOpen(true)}
      />
      <button
        type="button"
        aria-label="Abrir calendário"
        aria-expanded={open}
        className="absolute top-1/2 right-1.5 -translate-y-1/2 cursor-pointer rounded-lg p-1.5 text-muted hover:bg-raised hover:text-ink"
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          e.preventDefault();
          if (!open) input.current?.focus();
          setOpen(!open);
        }}
      >
        <Calendar size={16} />
      </button>
      {name && <input type="hidden" name={name} value={iso} />}
      {open && (
        <div
          ref={panel}
          popover="manual"
          role="group"
          aria-label="Calendário"
          className="fixed inset-auto m-0 w-72 rounded-2xl border border-line bg-panel p-3 text-sm text-ink shadow-xl shadow-black/60"
          // sem tirar o foco do campo, e sem o clique valer para o <label> em volta
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => e.preventDefault()}
        >
          <div className="mb-2 flex items-center">
            {arrow('Ano anterior', -12, ChevronsLeft)}
            {arrow('Mês anterior', -1, ChevronLeft)}
            <span className="flex-1 text-center font-semibold">{monthLabel(view)}</span>
            {arrow('Próximo mês', 1, ChevronRight)}
            {arrow('Próximo ano', 12, ChevronsRight)}
          </div>
          <div className="grid grid-cols-7 justify-items-center gap-y-0.5">
            {WEEK.map((day, i) => (
              <span key={i} className="py-1 text-xs text-muted">{day}</span>
            ))}
            {calendarDays(view).map((date) => (
              <button
                key={date}
                type="button"
                aria-label={formatDate(date)}
                aria-pressed={date === iso}
                onClick={() => pick(date)}
                className={`size-9 cursor-pointer rounded-full ${
                  date === iso
                    ? 'bg-accent font-semibold text-white'
                    : `hover:bg-raised ${monthOf(date) === view ? '' : 'text-muted/50'} ${date === now ? 'ring-1 ring-accent' : ''}`
                }`}
              >
                {Number(date.slice(8))}
              </button>
            ))}
          </div>
          <div className="mt-2 flex justify-between border-t border-line pt-2">
            <button type="button" className="cursor-pointer rounded-lg px-2 py-1 text-muted hover:bg-raised hover:text-ink" onClick={() => pick(addDays(now, -1))}>Ontem</button>
            <button type="button" className="cursor-pointer rounded-lg px-2 py-1 font-semibold text-good hover:bg-raised" onClick={() => pick(now)}>Hoje</button>
          </div>
        </div>
      )}
    </div>
  );
}
