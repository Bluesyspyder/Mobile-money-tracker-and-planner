// Pure SQL + seed data (no React Native imports) so it can also run under plain Node in tests/.

export const DATABASE_VERSION = 5;

/** The tables that existed when sync was introduced (v2). */
export const SYNC_TABLES_V2 = ['accounts', 'categories', 'recurring', 'budgets', 'goals', 'transactions'] as const;
/** Tables added in v3 (transfers between accounts, bill splitting). */
export const SYNC_TABLES_V3 = ['transfers', 'people', 'shared_expenses', 'shared_splits', 'settlements'] as const;
/** Every table that takes part in cloud sync, parents first. */
export const SYNC_TABLES = [...SYNC_TABLES_V2, ...SYNC_TABLES_V3] as const;

export const V1_SCHEMA_SQL = `
  CREATE TABLE accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('cash','bank','card','upi')),
    initial_balance INTEGER NOT NULL DEFAULT 0,
    icon TEXT NOT NULL,
    color TEXT NOT NULL,
    archived INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('expense','income')),
    icon TEXT NOT NULL,
    color TEXT NOT NULL,
    is_default INTEGER NOT NULL DEFAULT 0,
    archived INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    amount INTEGER NOT NULL CHECK (amount > 0),
    type TEXT NOT NULL CHECK (type IN ('expense','income')),
    category_id INTEGER NOT NULL REFERENCES categories(id),
    account_id INTEGER NOT NULL REFERENCES accounts(id),
    date TEXT NOT NULL,              -- ISO 'YYYY-MM-DD'
    note TEXT,
    receipt_uri TEXT,
    recurring_id INTEGER,
    source TEXT NOT NULL DEFAULT 'manual', -- manual | notification | sms | recurring
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX idx_tx_date ON transactions(date);
  CREATE INDEX idx_tx_category ON transactions(category_id);

  CREATE TABLE budgets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category_id INTEGER REFERENCES categories(id), -- NULL = overall monthly budget
    amount INTEGER NOT NULL CHECK (amount > 0),
    UNIQUE (category_id)
  );

  CREATE TABLE recurring (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    amount INTEGER NOT NULL,
    type TEXT NOT NULL,
    category_id INTEGER NOT NULL REFERENCES categories(id),
    account_id INTEGER NOT NULL REFERENCES accounts(id),
    note TEXT,
    frequency TEXT NOT NULL CHECK (frequency IN ('daily','weekly','monthly','yearly')),
    anchor_day INTEGER NOT NULL,     -- day-of-month the rule started on (clamped in short months)
    next_run_date TEXT NOT NULL
  );

  CREATE TABLE goals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    target_amount INTEGER NOT NULL,
    saved_amount INTEGER NOT NULL DEFAULT 0,
    deadline TEXT
  );
`;

export const DEFAULT_ACCOUNTS = [
  { name: 'UPI', type: 'upi', icon: '📱', color: '#5B8DEF' },
  { name: 'Cash', type: 'cash', icon: '💵', color: '#3DDC97' },
  { name: 'Bank', type: 'bank', icon: '🏦', color: '#F5B841' },
  { name: 'Card', type: 'card', icon: '💳', color: '#C77DFF' },
] as const;

export const DEFAULT_CATEGORIES = [
  { name: 'Food', type: 'expense', icon: '🍔', color: '#FF7A59' },
  { name: 'Groceries', type: 'expense', icon: '🛒', color: '#3DDC97' },
  { name: 'Transport', type: 'expense', icon: '🛵', color: '#5B8DEF' },
  { name: 'Shopping', type: 'expense', icon: '🛍️', color: '#C77DFF' },
  { name: 'Bills', type: 'expense', icon: '🧾', color: '#F5B841' },
  { name: 'Rent', type: 'expense', icon: '🏠', color: '#8D99AE' },
  { name: 'Health', type: 'expense', icon: '💊', color: '#EF476F' },
  { name: 'Entertainment', type: 'expense', icon: '🎬', color: '#FFD166' },
  { name: 'Subscriptions', type: 'expense', icon: '🔁', color: '#06D6A0' },
  { name: 'Education', type: 'expense', icon: '📚', color: '#118AB2' },
  { name: 'Other', type: 'expense', icon: '📦', color: '#ADB5BD' },
  { name: 'Salary', type: 'income', icon: '💼', color: '#3DDC97' },
  { name: 'Pocket Money', type: 'income', icon: '👛', color: '#FFD166' },
  { name: 'Refund', type: 'income', icon: '↩️', color: '#5B8DEF' },
  { name: 'Other Income', type: 'income', icon: '➕', color: '#ADB5BD' },
] as const;

export const NOW_SQL = `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`;
// RFC-4122-shaped random id (version 4).
const UUID_SQL = `lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', abs(random()) % 4 + 1, 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))`;

/**
 * v2: give every synced row a stable `uuid` and an `updated_at`, and record deletions as tombstones.
 *
 *  - Local integer ids are untouched; only the sync layer uses uuids.
 *  - Built-in accounts/categories get fixed ids so two phones don't each create their own "Food".
 *  - A budget's id is derived from its category, so there is only ever one per category (or one overall).
 *  - Triggers keep uuid/updated_at/tombstones current, so no existing query or screen has to change.
 *    `updated_at` is only auto-bumped when an UPDATE doesn't set it, which lets the sync engine
 *    apply remote changes without them being re-stamped as "now".
 */
export function migrationV2Sql(): string {
  const parts: string[] = [
    `
    CREATE TABLE sync_tombstones (
      table_name TEXT NOT NULL,
      uuid TEXT NOT NULL,
      deleted_at TEXT NOT NULL,
      PRIMARY KEY (table_name, uuid)
    );
    CREATE TABLE sync_state (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `,
  ];

  for (const t of SYNC_TABLES_V2) {
    parts.push(`
      ALTER TABLE ${t} ADD COLUMN uuid TEXT;
      ALTER TABLE ${t} ADD COLUMN updated_at TEXT;
      UPDATE ${t} SET uuid = ${UUID_SQL}, updated_at = ${NOW_SQL};
    `);
  }

  // Deterministic ids for the seeded rows (must run after the random backfill above).
  parts.push(`
    UPDATE accounts SET uuid = 'default-acc-' || lower(name) WHERE name IN ('UPI','Cash','Bank','Card');
    UPDATE categories SET uuid = 'default-cat-' || lower(replace(name, ' ', '-')) WHERE is_default = 1;
    UPDATE budgets SET uuid = 'budget-' || COALESCE((SELECT uuid FROM categories WHERE id = budgets.category_id), 'overall');
  `);

  for (const t of SYNC_TABLES_V2) {
    const newUuid =
      t === 'budgets'
        ? `'budget-' || COALESCE((SELECT uuid FROM categories WHERE id = NEW.category_id), 'overall')`
        : UUID_SQL;
    parts.push(syncSetupSql(t, newUuid));
  }

  return parts.join('\n');
}

/** Unique index + triggers that keep `uuid`, `updated_at` and delete-tombstones current for one table. */
function syncSetupSql(t: string, newUuid: string): string {
  return `
      CREATE UNIQUE INDEX idx_${t}_uuid ON ${t}(uuid);

      CREATE TRIGGER trg_${t}_ai AFTER INSERT ON ${t} WHEN NEW.uuid IS NULL
      BEGIN
        UPDATE ${t} SET uuid = ${newUuid}, updated_at = ${NOW_SQL} WHERE id = NEW.id;
      END;

      CREATE TRIGGER trg_${t}_au AFTER UPDATE ON ${t} WHEN NEW.updated_at IS OLD.updated_at
      BEGIN
        UPDATE ${t} SET updated_at = ${NOW_SQL} WHERE id = NEW.id;
      END;

      CREATE TRIGGER trg_${t}_bd BEFORE DELETE ON ${t} WHEN OLD.uuid IS NOT NULL
      BEGIN
        INSERT OR REPLACE INTO sync_tombstones (table_name, uuid, deleted_at)
        VALUES ('${t}', OLD.uuid, ${NOW_SQL});
      END;
    `;
}

/**
 * v3:
 *  - transfers: money moved between two of your own accounts (changes balances, not spending)
 *  - people / shared_expenses / shared_splits / settlements: bill splitting. A NULL person means "me".
 *  - transactions.receipt_path: where a receipt photo lives in cloud storage (receipt_uri stays device-local)
 * All new tables are synced, so they get the same uuid/updated_at/tombstone triggers as v2 tables.
 */
export function migrationV3Sql(): string {
  const parts: string[] = [
    `
    ALTER TABLE transactions ADD COLUMN receipt_path TEXT;

    CREATE TABLE transfers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      uuid TEXT,
      updated_at TEXT,
      amount INTEGER NOT NULL CHECK (amount > 0),
      from_account_id INTEGER NOT NULL REFERENCES accounts(id),
      to_account_id INTEGER NOT NULL REFERENCES accounts(id),
      date TEXT NOT NULL,
      note TEXT,
      CHECK (from_account_id <> to_account_id)
    );
    CREATE INDEX idx_transfers_date ON transfers(date);

    CREATE TABLE people (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      uuid TEXT,
      updated_at TEXT,
      name TEXT NOT NULL,
      archived INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE shared_expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      uuid TEXT,
      updated_at TEXT,
      description TEXT NOT NULL,
      amount INTEGER NOT NULL CHECK (amount > 0),
      paid_by_person_id INTEGER REFERENCES people(id), -- NULL = I paid
      date TEXT NOT NULL
    );

    CREATE TABLE shared_splits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      uuid TEXT,
      updated_at TEXT,
      shared_expense_id INTEGER NOT NULL REFERENCES shared_expenses(id) ON DELETE CASCADE,
      person_id INTEGER REFERENCES people(id),           -- NULL = my share
      share INTEGER NOT NULL CHECK (share >= 0)
    );
    CREATE INDEX idx_splits_expense ON shared_splits(shared_expense_id);

    CREATE TABLE settlements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      uuid TEXT,
      updated_at TEXT,
      person_id INTEGER NOT NULL REFERENCES people(id),
      amount INTEGER NOT NULL CHECK (amount > 0),
      direction TEXT NOT NULL CHECK (direction IN ('received','paid')), -- received = they paid me back
      date TEXT NOT NULL,
      note TEXT
    );
  `,
  ];
  for (const t of SYNC_TABLES_V3) parts.push(syncSetupSql(t, UUID_SQL));
  return parts.join('\n');
}

/**
 * v5: a receipt photo downloaded onto this phone (`receipt_uri`) is a fact about this phone, not an edit to the
 * transaction. The v2 update trigger stamped *any* update as "edited just now", so downloading a photo would
 * make this phone re-upload the row, other phones would pull it and download... and so on forever.
 * The trigger now ignores updates that change nothing but `receipt_uri`.
 */
export function migrationV5Sql(): string {
  return `
    DROP TRIGGER trg_transactions_au;
    CREATE TRIGGER trg_transactions_au AFTER UPDATE ON transactions
    WHEN NEW.updated_at IS OLD.updated_at AND (
         NEW.amount IS NOT OLD.amount OR NEW.type IS NOT OLD.type OR NEW.category_id IS NOT OLD.category_id
      OR NEW.account_id IS NOT OLD.account_id OR NEW.date IS NOT OLD.date OR NEW.note IS NOT OLD.note
      OR NEW.recurring_id IS NOT OLD.recurring_id OR NEW.source IS NOT OLD.source
      OR NEW.created_at IS NOT OLD.created_at OR NEW.receipt_path IS NOT OLD.receipt_path
      OR NEW.uuid IS NOT OLD.uuid OR NEW.receipt_uri IS OLD.receipt_uri)
    BEGIN
      UPDATE transactions SET updated_at = ${NOW_SQL} WHERE id = NEW.id;
    END;
  `;
}

/**
 * v4: payments spotted in notifications (Google Pay / PhonePe / bank SMS), waiting for the user to
 * accept or dismiss them. Deliberately NOT a sync table: it describes what this phone saw, and it can
 * hold raw message text, which should never leave the device. raw_text is wiped once a row is resolved;
 * the row itself stays for a while so the same payment is not offered again (see pruneDetected).
 */
export function migrationV4Sql(): string {
  return `
    CREATE TABLE detected_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      fingerprint TEXT NOT NULL UNIQUE,   -- same notification delivered twice -> one row
      source TEXT NOT NULL,               -- Android package that posted it
      amount INTEGER NOT NULL CHECK (amount > 0),
      type TEXT NOT NULL CHECK (type IN ('expense','income')),
      merchant TEXT,
      suggested_category TEXT,
      suggested_account TEXT,
      raw_text TEXT,
      posted_at INTEGER NOT NULL,         -- epoch ms, from the notification
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','dismissed'))
    );
    CREATE INDEX idx_detected_status ON detected_payments(status, posted_at);
  `;
}
