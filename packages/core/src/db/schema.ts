import { newId } from '../domain/id';
import { integer, sqliteTable, text, uniqueIndex, primaryKey, type AnySQLiteColumn } from 'drizzle-orm/sqlite-core';

const id = () => integer('id').primaryKey({ autoIncrement: true }).$defaultFn(() => newId());
const bool = (name: string) => integer(name, { mode: 'boolean' });

export const connections = sqliteTable('connections', {
  id: id(),
  itemId: text('item_id').notNull().unique(),
  name: text('name').notNull(),
  status: text('status'),
  lastSyncAt: text('last_sync_at'),
  lastError: text('last_error'),
  /** banco real da conexão (no Meu Pluggy o conector é genérico) */
  bankName: text('bank_name'),
  bankLogo: text('bank_logo'),
  bankColor: text('bank_color'),
  /** escolhido à mão: a sincronização não troca */
  bankLocked: integer('bank_locked', { mode: 'boolean' }).notNull().default(false),});

export const accounts = sqliteTable('accounts', {
  id: id(),
  name: text('name').notNull(),
  kind: text('kind', { enum: ['account', 'card'] }).notNull(),
  color: text('color').notNull().default('#7c6cf0'),
  openingBalanceCents: integer('opening_balance_cents').notNull().default(0),
  closingDay: integer('closing_day'),
  dueDay: integer('due_day'),
  limitCents: integer('limit_cents'),
  archived: bool('archived').notNull().default(false),
  connectionId: integer('connection_id').references(() => connections.id, { onDelete: 'set null' }),
  pluggyAccountId: text('pluggy_account_id').unique(),
  number: text('number'),
  bankBalanceCents: integer('bank_balance_cents'),
});

export const categories = sqliteTable('categories', {
  id: id(),
  name: text('name').notNull(),
  type: text('type', { enum: ['expense', 'income'] }).notNull(),
  color: text('color').notNull().default('#7c6cf0'),
  parentId: integer('parent_id'),
  icon: text('icon'),
  /** categorias que o app usa sozinho (reembolsos) */
  system: text('system', { enum: ['reimbursable', 'reimbursement'] }),
  archived: bool('archived').notNull().default(false),
});

export const recurrences = sqliteTable('recurrences', {
  id: id(),
  type: text('type', { enum: ['expense', 'income', 'transfer'] }).notNull(),
  description: text('description').notNull(),
  amountCents: integer('amount_cents').notNull(),
  accountId: integer('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  toAccountId: integer('to_account_id').references(() => accounts.id, { onDelete: 'cascade' }),
  categoryId: integer('category_id').references(() => categories.id, { onDelete: 'set null' }),
  frequency: text('frequency', { enum: ['weekly', 'monthly', 'yearly'] }).notNull(),
  startDate: text('start_date').notNull(),
  endDate: text('end_date'),
  skippedDates: text('skipped_dates', { mode: 'json' }).$type<string[]>().notNull().default([]),
  /** receita que abre os ciclos do planejamento; no máximo uma */
  salary: bool('salary').notNull().default(false),
});

export const entries = sqliteTable(
  'entries',
  {
    id: id(),
    type: text('type', { enum: ['expense', 'income', 'transfer'] }).notNull(),
    description: text('description').notNull(),
    amountCents: integer('amount_cents').notNull(),
    date: text('date').notNull(),
    accountId: integer('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
    toAccountId: integer('to_account_id').references(() => accounts.id, { onDelete: 'cascade' }),
    categoryId: integer('category_id').references(() => categories.id, { onDelete: 'set null' }),
    paid: bool('paid').notNull().default(false),
    /** só em cartão: mês de vencimento da fatura */
    invoiceMonth: text('invoice_month'),
    groupId: text('group_id'),
    installmentNumber: integer('installment_number'),
    installmentTotal: integer('installment_total'),
    recurrenceId: integer('recurrence_id').references(() => recurrences.id, { onDelete: 'set null' }),
    occurrenceDate: text('occurrence_date'),
    notes: text('notes'),
    source: text('source', { enum: ['manual', 'bank'] }).notNull().default('manual'),
    /** quem decidiu a categoria; o que é `user` nunca é trocado sozinho */
    categorySource: text('category_source', { enum: ['user', 'history', 'ai', 'system'] }),
    categorySetAt: text('category_set_at'),
    /** pagar com outro salário: o lançamento do salário escolhido */
    salaryEntryId: integer('salary_entry_id').references((): AnySQLiteColumn => entries.id, { onDelete: 'set null' }),
    /** Pix no crédito: nas duas movimentações da conta, a compra do cartão que é o gasto */
    pixEntryId: integer('pix_entry_id').references((): AnySQLiteColumn => entries.id, { onDelete: 'set null' }),
    /** você separou este Pix: não juntar de novo sozinho */
    pixSeparate: bool('pix_separate').notNull().default(false),
  },
  (t) => [uniqueIndex('entries_occurrence').on(t.recurrenceId, t.occurrenceDate)],
);

export const bankTransactions = sqliteTable('bank_transactions', {
  id: id(),
  pluggyId: text('pluggy_id').notNull().unique(),
  providerId: text('provider_id'),
  accountId: integer('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  date: text('date').notNull(),
  /** negativo = saiu dinheiro / gastou no cartão */
  amountCents: integer('amount_cents').notNull(),
  description: text('description').notNull(),
  status: text('status').notNull(),
  /** crédito de pagamento de fatura: não vira lançamento */
  isPayment: bool('is_payment').notNull().default(false),
  installmentNumber: integer('installment_number'),
  installmentTotal: integer('installment_total'),
  /** lançamento criado pela importação; null depois de conciliado com um manual ou excluído */
  entryId: integer('entry_id').references(() => entries.id, { onDelete: 'set null' }),
});

/** mês de vencimento por fatura, para não repetir chamadas a /bills (limite mensal) */
export const bills = sqliteTable('bills', {
  pluggyId: text('pluggy_id').primaryKey(),
  month: text('month'),
  checkedAt: text('checked_at').notNull(),
  accountId: integer('account_id').references(() => accounts.id, { onDelete: 'cascade' }),
  /** total cobrado pelo banco numa fatura fechada */
  totalCents: integer('total_cents'),
});

export const reconciliations = sqliteTable('reconciliations', {
  id: id(),
  bankTransactionId: integer('bank_transaction_id')
    .notNull()
    .unique()
    .references(() => bankTransactions.id, { onDelete: 'cascade' }),
  entryId: integer('entry_id').notNull().unique().references(() => entries.id, { onDelete: 'cascade' }),
  previous: text('previous', { mode: 'json' })
    .$type<{ paid: boolean; date: string; amountCents: number; invoiceMonth: string | null }>()
    .notNull(),
});

export const tags = sqliteTable('tags', { id: id(), name: text('name').notNull().unique() });

export const entryTags = sqliteTable(
  'entry_tags',
  {
    entryId: integer('entry_id').notNull().references(() => entries.id, { onDelete: 'cascade' }),
    tagId: integer('tag_id').notNull().references(() => tags.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.entryId, t.tagId] })],
);

export const people = sqliteTable('people', { id: id(), name: text('name').notNull().unique() });

export const shares = sqliteTable('shares', {
  id: id(),
  entryId: integer('entry_id').notNull().references(() => entries.id, { onDelete: 'cascade' }),
  personId: integer('person_id').notNull().references(() => people.id, { onDelete: 'cascade' }),
  amountCents: integer('amount_cents').notNull(),
  forgivenCents: integer('forgiven_cents').notNull().default(0),
});

export const settlements = sqliteTable('settlements', {
  id: id(),
  shareId: integer('share_id').notNull().references(() => shares.id, { onDelete: 'cascade' }),
  amountCents: integer('amount_cents').notNull(),
  date: text('date').notNull(),
  /** quem pagou para inteirar a parte desta pessoa; vazio = ela mesma */
  payerId: integer('payer_id').references(() => people.id, { onDelete: 'set null' }),
  /** entrada (PIX) que quitou; null = dinheiro fora das contas */
  incomeEntryId: integer('income_entry_id').references(() => entries.id, { onDelete: 'cascade' }),
});

export const budgets = sqliteTable(
  'budgets',
  {
    id: id(),
    categoryId: integer('category_id').notNull().references(() => categories.id, { onDelete: 'cascade' }),
    month: text('month').notNull(),
    limitCents: integer('limit_cents').notNull(),
  },
  (t) => [uniqueIndex('budgets_category_month').on(t.categoryId, t.month)],
);

/** respostas da IA por descrição, para nunca pagar duas vezes pela mesma */
export const aiCategories = sqliteTable(
  'ai_categories',
  {
    key: text('key').notNull(),
    type: text('type', { enum: ['expense', 'income'] }).notNull(),
    /** null = a IA não soube dizer */
    categoryId: integer('category_id').references(() => categories.id, { onDelete: 'set null' }),
    /** lista de categorias na hora da pergunta */
    signature: text('signature').notNull(),
  },
  (t) => [primaryKey({ columns: [t.key, t.type] })],
);

/** preferências do app; o que não está gravado vale o padrão */
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

export const agendaEvents = sqliteTable('agenda_events', {
  id: id(),
  title: text('title').notNull(),
  date: text('date').notNull(),
  done: bool('done').notNull().default(false),
});
