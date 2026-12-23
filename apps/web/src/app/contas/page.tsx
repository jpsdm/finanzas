import Link from 'next/link';
import { formatBRL } from '@finanzas/core/domain/money';
import { accountBalance } from '@finanzas/core/features/reports';
import { getView } from '@/features/view';
import { AccountDialog, ArchiveAccount } from '@/ui/account-form';
import { BankLogo } from '@/ui/bank-logo';
import { Empty, Page, PageHead } from '@/ui/parts';

export default async function Accounts() {
  const { ledger, logos } = await getView();
  const accounts = ledger.accounts.filter((a) => a.kind === 'account');
  return (
    <Page>
      <PageHead title="Contas">
        <AccountDialog kind="account" />
      </PageHead>
      <div className="px-6 py-3">
        {accounts.map((a) => (
          <div key={a.id} className={`flex items-center gap-3 border-b border-line py-3.5 text-sm ${a.archived ? 'opacity-50' : ''}`}>
            <BankLogo {...logos.get(a.id)!} size={40} />
            <Link href={`/lancamentos?conta=${a.id}`} className="min-w-0 flex-1">
              <p className="truncate font-medium">{a.name}</p>
              <p className="text-xs text-muted">{a.pluggyAccountId ? 'Conta conectada' : 'Conta manual'}</p>
            </Link>
            <span className="money font-medium text-info">{formatBRL(accountBalance(ledger, a.id))}</span>
            <ArchiveAccount account={a} />
            <AccountDialog kind="account" account={a} />
          </div>
        ))}
        {!accounts.length && <Empty>Nenhuma conta ainda.</Empty>}
      </div>
    </Page>
  );
}
