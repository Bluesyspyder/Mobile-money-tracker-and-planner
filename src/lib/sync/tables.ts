// Plain TypeScript with only relative `.ts` imports in src/lib/sync/*, so tests/ can run it under Node.

export type SyncTable =
  | 'accounts'
  | 'categories'
  | 'recurring'
  | 'budgets'
  | 'goals'
  | 'transactions'
  | 'transfers'
  | 'people'
  | 'shared_expenses'
  | 'shared_splits'
  | 'settlements';

export type TableSpec = {
  name: SyncTable;
  /** Plain columns copied as-is between the phone and the server. Also the SQL column whitelist. */
  fields: string[];
  /** Local integer foreign keys. On the server they are stored as the parent row's uuid. */
  refs: { column: string; table: SyncTable }[];
  /**
   * Only synced to your own personal space, never to a shared household. In these tables a NULL person means
   * "me", which would mean someone else on the other person's phone.
   */
  personalOnly?: boolean;
};

/** The tables to sync for a space: a shared household gets everything except the personal-only ones. */
export const specsFor = (isPersonalSpace: boolean): TableSpec[] =>
  TABLE_SPECS.filter((s) => isPersonalSpace || !s.personalOnly);

/**
 * Parents come before children, so a pulled child can always find its parent.
 * `transactions.receipt_uri` is deliberately absent: it is a path on this phone only.
 */
export const TABLE_SPECS: TableSpec[] = [
  { name: 'accounts', fields: ['name', 'type', 'initial_balance', 'icon', 'color', 'archived'], refs: [] },
  { name: 'categories', fields: ['name', 'type', 'icon', 'color', 'is_default', 'archived'], refs: [] },
  {
    name: 'recurring',
    fields: ['amount', 'type', 'note', 'frequency', 'anchor_day', 'next_run_date'],
    refs: [
      { column: 'category_id', table: 'categories' },
      { column: 'account_id', table: 'accounts' },
    ],
  },
  { name: 'budgets', fields: ['amount'], refs: [{ column: 'category_id', table: 'categories' }] },
  { name: 'goals', fields: ['name', 'target_amount', 'saved_amount', 'deadline'], refs: [] },
  {
    name: 'transactions',
    fields: ['amount', 'type', 'date', 'note', 'source', 'created_at', 'receipt_path'],
    refs: [
      { column: 'category_id', table: 'categories' },
      { column: 'account_id', table: 'accounts' },
      { column: 'recurring_id', table: 'recurring' },
    ],
  },
  {
    name: 'transfers',
    fields: ['amount', 'date', 'note'],
    refs: [
      { column: 'from_account_id', table: 'accounts' },
      { column: 'to_account_id', table: 'accounts' },
    ],
  },
  { name: 'people', fields: ['name', 'archived'], refs: [], personalOnly: true },
  {
    name: 'shared_expenses',
    fields: ['description', 'amount', 'date'],
    refs: [{ column: 'paid_by_person_id', table: 'people' }],
    personalOnly: true,
  },
  {
    name: 'shared_splits',
    fields: ['share'],
    refs: [
      { column: 'shared_expense_id', table: 'shared_expenses' },
      { column: 'person_id', table: 'people' },
    ],
    personalOnly: true,
  },
  {
    name: 'settlements',
    fields: ['amount', 'direction', 'date', 'note'],
    refs: [{ column: 'person_id', table: 'people' }],
    personalOnly: true,
  },
];
