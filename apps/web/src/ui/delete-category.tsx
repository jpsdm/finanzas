'use client';

import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { removeCategory } from '@/app/actions';
import { ActionButton, Modal } from './forms';

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Excluir pergunta o destino do que estava na categoria. */
export function DeleteCategory({ id, name, entries, recurrences, subcategories }: { id: number; name: string; entries: number; recurrences: number; subcategories: number }) {
  const [asking, setAsking] = useState(false);
  const used = [
    entries && count(entries, 'lançamento', 'lançamentos'),
    recurrences && count(recurrences, 'conta fixa', 'contas fixas'),
  ].filter(Boolean);
  return (
    <>
      <button type="button" title="Excluir categoria" aria-label={`Excluir a categoria ${name}`} className="cursor-pointer p-1 text-muted hover:text-bad" onClick={() => setAsking(true)}>
        <Trash2 size={15} />
      </button>
      {asking && (
        <Modal title={`Excluir “${name}”?`} onClose={() => setAsking(false)}>
          <div className="flex flex-col gap-3">
            <p className="text-muted">
              {used.length ? `Há ${used.join(' e ')} nesta categoria.` : 'Não há lançamentos nesta categoria.'}
              {subcategories > 0 && ` ${count(subcategories, 'subcategoria vai', 'subcategorias vão')} junto.`}
              {' '}Os limites de gasto dela também saem.
            </p>
            {used.length > 0 ? (
              <>
                <ActionButton action={removeCategory} fields={{ id, mode: 'keep' }} className="btn-primary w-full">
                  Manter os lançamentos, sem categoria
                </ActionButton>
                <ActionButton action={removeCategory} fields={{ id, mode: 'delete' }} className="btn w-full !text-bad">
                  Apagar a categoria e tudo que está nela
                </ActionButton>
                <p className="text-xs text-muted">Apagar tudo muda saldos e relatórios e não dá para desfazer.</p>
              </>
            ) : (
              <ActionButton action={removeCategory} fields={{ id, mode: 'keep' }} className="btn-primary w-full !bg-bad">
                Excluir
              </ActionButton>
            )}
            <button type="button" className="cursor-pointer text-muted" onClick={() => setAsking(false)}>
              Cancelar
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
