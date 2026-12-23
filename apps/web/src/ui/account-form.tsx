import { Archive, ArchiveRestore, CirclePlus, Pencil } from 'lucide-react';
import { archiveAccount, saveAccount } from '@/app/actions';
import type { Ledger } from '@finanzas/core/features/reports';
import { ActionButton, Dialog, Form } from './forms';
import { MoneyInput } from '@/ui/money-input';

type Account = Ledger['accounts'][number];
const asInput = (cents?: number | null) => (cents ? (cents / 100).toFixed(2).replace('.', ',') : '');

export function AccountDialog({ kind, account }: { kind: 'account' | 'card'; account?: Account }) {
  const noun = kind === 'card' ? 'cartão' : 'conta';
  return (
    <Dialog
      title={account ? `Editar ${noun}` : `Adicionar ${noun}`}
      className={account ? 'btn-icon' : 'btn-soft'}
      label={
        account ? (
          <Pencil size={16} />
        ) : (
          <>
            <CirclePlus size={16} /> Adicionar {noun}
          </>
        )
      }
    >
      <Form action={saveAccount} className="flex flex-col gap-4">
        {account && <input type="hidden" name="id" value={account.id} />}
        <input type="hidden" name="kind" value={kind} />
        <label className="label">
          Nome
          <input name="name" className="field" required defaultValue={account?.name} />
        </label>
        {kind === 'account' ? (
          <label className="label">
            Saldo inicial
            <MoneyInput name="opening" className="field" defaultValue={asInput(account?.openingBalanceCents)} />
          </label>
        ) : (
          <div className="grid grid-cols-3 gap-3">
            <label className="label">
              Fecha dia
              <input name="closingDay" type="number" min={1} max={31} className="field" required defaultValue={account?.closingDay ?? ''} />
            </label>
            <label className="label">
              Vence dia
              <input name="dueDay" type="number" min={1} max={31} className="field" required defaultValue={account?.dueDay ?? ''} />
            </label>
            <label className="label">
              Limite
              <MoneyInput name="limit" className="field" defaultValue={asInput(account?.limitCents)} />
            </label>
          </div>
        )}
        <label className="label">
          Cor
          <input name="color" type="color" defaultValue={account?.color ?? '#3fa65e'} />
        </label>
        <button className="btn-primary">Salvar</button>
      </Form>
    </Dialog>
  );
}

export function ArchiveAccount({ account }: { account: Account }) {
  return (
    <ActionButton
      action={archiveAccount}
      fields={{ id: account.id, archived: account.archived ? '0' : '1' }}
      className="btn-icon"
      title={account.archived ? 'Reativar' : 'Arquivar'}
    >
      {account.archived ? <ArchiveRestore size={16} /> : <Archive size={16} />}
    </ActionButton>
  );
}
