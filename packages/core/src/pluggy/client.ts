/** Cliente Pluggy. Só roda no servidor: as credenciais nunca vão para o navegador. */
export type PluggyItem = {
  status?: string;
  consentExpiresAt?: string | null;
  connector?: { name?: string; imageUrl?: string; primaryColor?: string };
  error?: { code?: string; message?: string } | null;
};
export type PluggyAccount = {
  id: string;
  type: 'BANK' | 'CREDIT';
  name: string;
  marketingName?: string | null;
  number?: string | null;
  balance: number;
  bankData?: { transferNumber?: string | null } | null;
  creditData?: {
    balanceCloseDate?: string | null;
    balanceDueDate?: string | null;
    creditLimit?: number | null;
    availableCreditLimit?: number | null;
  } | null;
};
export type PluggyTransaction = {
  id: string;
  providerId?: string | null;
  date: string;
  description: string;
  amount: number;
  type: 'DEBIT' | 'CREDIT';
  status?: 'PENDING' | 'POSTED';
  operationType?: string | null;
  creditCardMetadata?: { installmentNumber?: number; totalInstallments?: number; billId?: string } | null;
};
export type PluggyBill = { id: string; dueDate: string; totalAmount?: number };
export type PluggyConnector = { name: string; imageUrl?: string | null; primaryColor?: string | null };

export interface PluggyClient {
  item(itemId: string): Promise<PluggyItem>;
  accounts(itemId: string): Promise<PluggyAccount[]>;
  transactions(accountId: string, dateFrom: string): Promise<PluggyTransaction[]>;
  bills(accountId: string): Promise<PluggyBill[]>;
  /** instituições disponíveis, com logo */
  connectors(): Promise<PluggyConnector[]>;
}

const BASE = 'https://api.pluggy.ai';
let cachedKey: { value: string; expiresAt: number } | null = null;
let cachedConnectors: PluggyConnector[] | null = null;

export function httpClient(clientId: string, clientSecret: string): PluggyClient {
  async function apiKey() {
    if (cachedKey && cachedKey.expiresAt > Date.now()) return cachedKey.value;
    const res = await fetch(`${BASE}/auth`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ clientId, clientSecret }),
    });
    if (!res.ok) throw new Error(`Pluggy recusou as credenciais (${res.status})`);
    const { apiKey: value } = (await res.json()) as { apiKey: string };
    cachedKey = { value, expiresAt: Date.now() + 110 * 60_000 };
    return value;
  }

  async function call<T>(path: string): Promise<T> {
    const res = await fetch(`${BASE}${path}`, {
      headers: { 'X-API-KEY': await apiKey(), 'content-type': 'application/json' },
      cache: 'no-store',
    });
    if (!res.ok) {
      // o motivo vem no corpo; sem ele o erro não diz o que fazer
      const body = (await res.json().catch(() => null)) as { codeDescription?: string; message?: string } | null;
      const reason = [body?.codeDescription, body?.message].filter(Boolean).join(': ');
      throw new Error(`Pluggy respondeu ${res.status} em ${path.split('?')[0]}${reason ? ` (${reason})` : ''}`);
    }
    return (await res.json()) as T;
  }

  const q = encodeURIComponent;
  return {
    item: (id) => call(`/items/${q(id)}`),
    accounts: async (id) => (await call<{ results: PluggyAccount[] }>(`/accounts?itemId=${q(id)}`)).results,
    async transactions(accountId, dateFrom) {
      const all: PluggyTransaction[] = [];
      let query: string | null = `?accountId=${q(accountId)}&dateFrom=${dateFrom}`;
      while (query) {
        const page: { results: PluggyTransaction[]; next: string | null } = await call(`/v2/transactions${query}`);
        all.push(...page.results);
        query = page.next;
      }
      return all;
    },
    async connectors() {
      cachedConnectors ??= (await call<{ results: PluggyConnector[] }>('/connectors?countries=BR')).results;
      return cachedConnectors;
    },
    bills: async (accountId) => (await call<{ results: PluggyBill[] }>(`/bills?accountId=${q(accountId)}`)).results,
  };
}
