import { Link2 } from 'lucide-react';
import { doJoinPix, doSplitPix } from '@/app/actions';
import { formatDate } from '@finanzas/core/domain/dates';
import { formatBRL } from '@finanzas/core/domain/money';
import type { Ledger } from '@finanzas/core/features/reports';
import { ActionButton, Dialog, Form } from './forms';

type Entry = Ledger['entries'][number];

/** Debaixo da compra: quanto foi enviado, quanto foi taxa e as movimentações da conta. */
export function PixParts({ charge, legs, ledger }: { charge: Entry; legs: Entry[]; ledger: Ledger }) {
  const sent = legs.find((l) => l.type === 'expense')?.amountCents ?? legs[0]!.amountCents;
  // parcelado: a taxa é sobre o total da compra
  const fee = charge.amountCents * (charge.installmentTotal ?? 1) - sent;
  return (
    <details className="-mt-1 mb-1 ml-[4.25rem] text-xs text-muted">
      <summary className="cursor-pointer select-none hover:text-ink">
        <span className="money">
          {formatBRL(sent)} enviados{fee > 0 ? ` + ${formatBRL(fee)} de taxa` : ''}
        </span>
      </summary>
      <ul className="mt-1.5 flex flex-col gap-1 border-l border-line pl-3">
        {legs.map((leg) => (
          <li key={leg.id} className="flex gap-3">
            <span className="money shrink-0">{formatDate(leg.date)}</span>
            <span className="min-w-0 flex-1 truncate">
              {leg.description} ({ledger.accountById.get(leg.accountId)?.name})
            </span>
            <span className="money shrink-0">
              {leg.type === 'income' ? '+' : '-'}
              {formatBRL(leg.amountCents)}
            </span>
          </li>
        ))}
        <li>Essas movimentações não contam como receita nem despesa.</li>
        <li>
          <ActionButton action={doSplitPix} fields={{ chargeId: charge.id }} confirm="As movimentações voltam a aparecer como três lançamentos." confirmLabel="Separar" title="Separar Pix no crédito">
            Separar
          </ActionButton>
        </li>
      </ul>
    </details>
  );
}

/** Para a entrada de Pix no crédito que o app não soube juntar sozinho. */
export function PixJoin({
  incomeId,
  cents,
  candidates,
}: {
  incomeId: number;
  cents: number;
  candidates: { id: number; description: string; date: string; cents: number }[];
}) {
  return (
    <Dialog
      title="Juntar Pix no crédito"
      className="flex cursor-pointer items-center gap-1 text-xs text-warn hover:text-ink"
      label={
        <>
          <Link2 size={14} /> Juntar
        </>
      }
    >
      {candidates.length ? (
        <Form action={doJoinPix} className="flex flex-col gap-3">
          <input type="hidden" name="incomeId" value={incomeId} />
          <p className="text-sm text-muted">Qual compra do cartão pagou este Pix de {formatBRL(cents)}?</p>
          <select name="chargeId" className="field">
            {candidates.map((c) => (
              <option key={c.id} value={c.id}>
                {formatDate(c.date)} · {formatBRL(c.cents)} · {c.description}
              </option>
            ))}
          </select>
          <button className="btn-primary">Juntar</button>
        </Form>
      ) : (
        <p className="text-sm text-muted">A compra no cartão ainda não chegou. Depois da próxima sincronização ela deve aparecer aqui.</p>
      )}
    </Dialog>
  );
}
