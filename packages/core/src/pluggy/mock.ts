/** Banco fictício para testar a sincronização sem credenciais (PLUGGY_MOCK=1). */
import { addDays, today } from '@finanzas/core/domain/dates';
import type { PluggyClient } from './client';

const logo = (color: string, text: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="${color}"/><text x="20" y="26" font-family="sans-serif" font-size="17" font-weight="700" fill="#fff" text-anchor="middle">${text}</text></svg>`)}`;

export function mockClient(now = today()): PluggyClient {
  const at = (days: number) => `${addDays(now, days)}T15:00:00.000Z`;
  return {
    item: async () => ({ status: 'UPDATED', connector: { name: 'MeuPluggy' } }),
    accounts: async () => [
      { id: 'mock-bank', type: 'BANK', name: 'Conta Exemplo', number: '0001/1111-1', balance: 1234.56, bankData: { transferNumber: '260/0001/1111-1' } },
      {
        id: 'mock-card',
        type: 'CREDIT',
        name: 'Cartão Exemplo',
        number: '9999',
        balance: 320.4,
        creditData: {
          balanceCloseDate: '2027-01-25',
          balanceDueDate: '2027-02-04',
          creditLimit: 5000,
          availableCreditLimit: 4679.6,
        },
      },
    ],
    transactions: async (accountId) =>
      accountId === 'mock-bank'
        ? [
            { id: 'm1', date: at(-3), description: 'Internet Fictícia', amount: -99.9, type: 'DEBIT', status: 'POSTED' },
            { id: 'm2', date: at(-2), description: 'PIX recebido Ana Exemplo', amount: 50, type: 'CREDIT', status: 'POSTED' },
            { id: 'm3', date: at(-1), description: 'Salário Empresa Exemplo', amount: 3000, type: 'CREDIT', status: 'POSTED' },
          ]
        : [
            { id: 'm4', date: at(-4), description: 'Padaria Exemplo', amount: 32.4, type: 'DEBIT', status: 'POSTED' },
            {
              id: 'm5',
              date: at(-6),
              description: 'Loja Exemplo',
              amount: 96,
              type: 'DEBIT',
              status: 'POSTED',
              creditCardMetadata: { installmentNumber: 1, totalInstallments: 3 },
            },
          ],
    connectors: async () => [
      { name: 'Nubank', primaryColor: '8a05be', imageUrl: logo('#8a05be', 'nu') },
      { name: 'Bradesco', primaryColor: 'cc092f', imageUrl: logo('#cc092f', 'br') },
    ],
    bills: async () => [],
    refresh: async () => {},
  };
}
