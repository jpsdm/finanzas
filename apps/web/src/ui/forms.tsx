'use client';

import { createContext, startTransition, useActionState, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';

export type State = { ok?: number; error?: string; message?: string };
export type Action = (prev: State, data: FormData) => Promise<State>;

export const DialogClose = createContext<(() => void) | null>(null);

/** Formulário ligado a uma server action; mostra erros e fecha o diálogo quando dá certo. */
export function Form({
  action,
  children,
  className,
  id,
  beforeSubmit,
  messageClass = 'w-full',
  onSuccess,
}: {
  action: Action;
  children: ReactNode;
  className?: string;
  id?: string;
  messageClass?: string;
  onSuccess?: () => void;
  /** devolva false para segurar o envio (ex.: perguntar algo antes) */
  beforeSubmit?: () => boolean;
}) {
  const [state, run, pending] = useActionState(action, {});
  const close = useContext(DialogClose);
  const form = useRef<HTMLFormElement>(null);
  // trava já no clique, antes de o React redesenhar como pendente
  const sending = useRef(false);
  const clicked = useRef<Element | null>(null);
  useEffect(() => {
    sending.current = false;
  }, [state]);
  // o botão que enviou mostra o giro (ver `data-loading` em globals.css)
  useEffect(() => {
    const button = clicked.current;
    if (!pending || !button) return;
    button.setAttribute('data-loading', '');
    button.setAttribute('aria-busy', 'true');
    return () => {
      button.removeAttribute('data-loading');
      button.removeAttribute('aria-busy');
    };
  }, [pending]);
  useEffect(() => {
    if (!state.ok) return;
    onSuccess?.();
    if (close) close();
    else form.current?.reset();
    // só a resposta da ação dispara; as funções mudam a cada desenho
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.ok, close]);
  return (
    // onSubmit em vez de `action`: assim o que você digitou não é apagado quando há erro
    <form
      ref={form}
      id={id}
      className={className}
      onSubmit={(event) => {
        event.preventDefault();
        if (sending.current || (beforeSubmit && !beforeSubmit())) return;
        // com o botão clicado, o valor dele vai junto
        const data = new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter);
        sending.current = true;
        // enviado por código ou pela tecla Enter: vale o botão principal
        clicked.current =
          (event.nativeEvent as SubmitEvent).submitter ??
          (id ? document.querySelector(`button[form="${CSS.escape(id)}"]`) : null) ??
          event.currentTarget.querySelector('button:not([type="button"])');
        startTransition(() => run(data));
      }}
    >
      <fieldset disabled={pending} className="contents">
        {children}
      </fieldset>
      {state.error && <p className={`text-sm text-bad ${messageClass}`}>{state.error}</p>}
      {state.message && <p className={`text-sm text-good ${messageClass}`}>{state.message}</p>}
    </form>
  );
}

export function Dialog({
  label,
  title,
  className = 'btn',
  children,
}: {
  label: ReactNode;
  title: string;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const close = useRef(() => setOpen(false)).current;
  useEffect(() => {
    if (!open) return;
    ref.current?.showModal();
    // o navegador focaria o botão de fechar; vai direto ao primeiro campo
    const first = ref.current?.querySelector<HTMLElement>('input:not([type=hidden]):not([type=checkbox]), select');
    first?.focus();
    // valor já preenchido fica selecionado: digitar substitui em vez de emendar no "0,00"
    if (first instanceof HTMLInputElement && first.inputMode === 'decimal') first.select();
  }, [open]);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)} aria-label={title}>
        {label}
      </button>
      {open && (
        <dialog
          ref={ref}
          // o "close" de uma janela interna não pode fechar esta
          onClose={(event) => event.target === event.currentTarget && close()}
          className="w-[min(27.5rem,95vw)] max-h-[94vh] overflow-y-auto rounded-3xl border border-line bg-panel p-7 text-left"
        >
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-semibold">{title}</h2>
            <button type="button" onClick={close} aria-label="Fechar" className="cursor-pointer text-muted">
              <X size={18} />
            </button>
          </div>
          <DialogClose.Provider value={close}>{children}</DialogClose.Provider>
        </dialog>
      )}
    </>
  );
}

/** Janela de pergunta por cima da página (ou de outra janela). */
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClose={(event) => {
        event.stopPropagation();
        onClose();
      }}
      className="w-[min(24rem,95vw)] rounded-3xl border border-line bg-panel p-6 text-left text-sm font-normal whitespace-normal text-ink"
    >
      <h2 className="mb-3 text-base font-semibold">{title}</h2>
      {children}
    </dialog>
  );
}

/** Botão de uma ação só. Com `confirm`, pergunta antes numa janela. */
export function ActionButton({
  action,
  fields,
  children,
  className = 'btn-link',
  confirm,
  confirmLabel = 'Excluir',
  title,
  inline,
}: {
  action: Action;
  fields: Record<string, string | number>;
  children: ReactNode;
  className?: string;
  /** a pergunta feita antes de agir */
  confirm?: string;
  confirmLabel?: string;
  title?: string;
  /** o botão entra direto na linha de quem chama, e a resposta vai para baixo dela */
  inline?: boolean;
}) {
  const [asking, setAsking] = useState(false);
  const hidden = Object.entries(fields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />);
  if (confirm) {
    return (
      <>
        <button type="button" className={className} title={title} aria-label={title} onClick={() => setAsking(true)}>
          {children}
        </button>
        {asking && (
          <Modal title={title ?? confirmLabel} onClose={() => setAsking(false)}>
            <Form action={action} className="flex flex-wrap justify-end gap-2" onSuccess={() => setAsking(false)}>
              {hidden}
              <p className="mb-2 w-full text-muted">{confirm}</p>
              <button type="button" className="btn" onClick={() => setAsking(false)}>
                Cancelar
              </button>
              <button className={`btn-primary ${confirmLabel === 'Excluir' || confirmLabel === 'Remover' ? '!bg-bad' : ''}`}>{confirmLabel}</button>
            </Form>
          </Modal>
        )}
      </>
    );
  }
  return (
    <Form
      action={action}
      className={inline ? 'contents' : 'inline-flex flex-wrap items-center gap-2'}
      messageClass={inline ? 'order-last w-full' : undefined}
    >
      {hidden}
      <button className={className} title={title}>
        {children}
      </button>
    </Form>
  );
}
