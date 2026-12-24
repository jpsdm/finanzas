/** O resumo que a Siri e os widgets leem sem abrir o app. Fica só no aparelho. */
import { File, Paths } from 'expo-file-system';
import { accountBalance, monthTotals, type Ledger } from '@finanzas/core/features/reports';
import { monthOf, today } from '@finanzas/core/domain/dates';
import { refreshWidgets } from './widgets';

export function saveSnapshot(ledger: Ledger) {
  const balanceCents = ledger.accounts
    .filter((a) => !a.archived && a.kind === 'account')
    .reduce((sum, a) => sum + accountBalance(ledger, a.id), 0);
  const snapshot = { balanceCents, spentCents: monthTotals(ledger, monthOf(today())).expense, at: Date.now() };
  try {
    // lido pelo BalanceIntent.swift (iOS) e pelo widget de saldo do Android
    new File(Paths.document, 'resumo.json').write(JSON.stringify(snapshot));
    refreshWidgets(snapshot);
  } catch (error) {
    console.warn('finanzas: resumo para Siri e widgets não gravado', error);
  }
}
