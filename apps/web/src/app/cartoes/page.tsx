import Link from 'next/link';
import { getView } from '@/features/view';
import { AccountDialog, ArchiveAccount } from '@/ui/account-form';
import { BankLogo } from '@/ui/bank-logo';
import { Empty, Page, PageHead } from '@/ui/parts';

export default async function Cards() {
  const { ledger, logos } = await getView();
  const cards = ledger.accounts.filter((a) => a.kind === 'card');
  return (
    <Page>
      <PageHead title="Cartões de Crédito">
        <AccountDialog kind="card" />
      </PageHead>
      <div className="px-6 py-3">
        {cards.map((c) => (
          <div key={c.id} className={`flex items-center gap-3 border-b border-line py-3.5 text-sm ${c.archived ? 'opacity-50' : ''}`}>
            <BankLogo {...logos.get(c.id)!} size={40} square />
            <Link href={`/cartoes/${c.id}`} className="min-w-0 flex-1">
              <p className="truncate font-medium">{c.name}</p>
              <p className="text-xs text-muted">
                {c.pluggyAccountId ? 'Cartão conectado' : 'Cartão manual'}, fecha dia {c.closingDay}, vence dia {c.dueDay}
              </p>
            </Link>
            <Link href={`/cartoes/${c.id}`} className="btn">Ver fatura</Link>
            <ArchiveAccount account={c} />
            <AccountDialog kind="card" account={c} />
          </div>
        ))}
        {!cards.length && <Empty>Nenhum cartão ainda.</Empty>}
      </div>
    </Page>
  );
}
