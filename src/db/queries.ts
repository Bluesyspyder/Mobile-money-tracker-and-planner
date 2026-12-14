import type { SQLiteDatabase } from 'expo-sqlite';

export type TxType = 'expense' | 'income';

export type Category = { id: number; name: string; type: TxType; icon: string; color: string };
export type Account = { id: number; name: string; type: string; icon: string; color: string };

export type TransactionRow = {
  id: number;
  amount: number;
  type: TxType;
  date: string;
  note: string | null;
  receipt_uri: string | null;
  receipt_path: string | null;
  category_name: string;
  category_icon: string;
  category_color: string;
  account_name: string;
};

export type MonthSummary = { expense: number; income: number };
export type CategoryTotal = { id: number; name: string; icon: string; color: string; total: number };

/** Active categories of a type; `alsoId` keeps one archived category visible (editing an old transaction). */
export function getCategories(db: SQLiteDatabase, type: TxType, alsoId = -1) {
  return db.getAllAsync<Category>(
    'SELECT id, name, type, icon, color FROM categories WHERE type = ? AND (archived = 0 OR id = ?) ORDER BY id',
    type,
    alsoId,
  );
}

export function getAccounts(db: SQLiteDatabase, alsoId = -1) {
  return db.getAllAsync<Account>(
    'SELECT id, name, type, icon, color FROM accounts WHERE archived = 0 OR id = ? ORDER BY id',
    alsoId,
  );
}

export function addTransaction(
  db: SQLiteDatabase,
  tx: {
    amount: number;
    type: TxType;
    categoryId: number;
    accountId: number;
    date: string;
    note?: string;
    receiptUri?: string | null;
  },
) {
  return db.runAsync(
    'INSERT INTO transactions (amount, type, category_id, account_id, date, note, receipt_uri) VALUES (?, ?, ?, ?, ?, ?, ?)',
    tx.amount, tx.type, tx.categoryId, tx.accountId, tx.date, tx.note?.trim() || null, tx.receiptUri ?? null,
  );
}

export function deleteTransaction(db: SQLiteDatabase, id: number) {
  return db.runAsync('DELETE FROM transactions WHERE id = ?', id);
}

const TX_SELECT = `
  SELECT t.id, t.amount, t.type, t.date, t.note, t.receipt_uri, t.receipt_path,
         c.name AS category_name, c.icon AS category_icon, c.color AS category_color,
         a.name AS account_name
  FROM transactions t
  JOIN categories c ON c.id = t.category_id
  JOIN accounts a ON a.id = t.account_id`;

export function getRecentTransactions(db: SQLiteDatabase, limit = 5) {
  return db.getAllAsync<TransactionRow>(`${TX_SELECT} ORDER BY t.date DESC, t.id DESC LIMIT ?`, limit);
}

export function getTransactions(
  db: SQLiteDatabase,
  opts: { month?: string; search?: string; categoryId?: number | null; accountId?: number | null; type?: TxType | null } = {},
) {
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (opts.categoryId != null) {
    where.push('t.category_id = ?');
    params.push(opts.categoryId);
  }
  if (opts.accountId != null) {
    where.push('t.account_id = ?');
    params.push(opts.accountId);
  }
  if (opts.type) {
    where.push('t.type = ?');
    params.push(opts.type);
  }
  if (opts.month) {
    where.push("substr(t.date, 1, 7) = ?");
    params.push(opts.month);
  }
  if (opts.search?.trim()) {
    where.push('(t.note LIKE ? OR c.name LIKE ?)');
    const q = `%${opts.search.trim()}%`;
    params.push(q, q);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  return db.getAllAsync<TransactionRow>(`${TX_SELECT} ${clause} ORDER BY t.date DESC, t.id DESC`, params);
}

export async function getMonthSummary(db: SQLiteDatabase, month: string): Promise<MonthSummary> {
  const row = await db.getFirstAsync<MonthSummary>(
    `SELECT
       COALESCE(SUM(CASE WHEN type = 'expense' THEN amount END), 0) AS expense,
       COALESCE(SUM(CASE WHEN type = 'income' THEN amount END), 0) AS income
     FROM transactions WHERE substr(date, 1, 7) = ?`,
    month,
  );
  return row ?? { expense: 0, income: 0 };
}

export function getExpenseByCategory(db: SQLiteDatabase, month: string) {
  return db.getAllAsync<CategoryTotal>(
    `SELECT c.id, c.name, c.icon, c.color, SUM(t.amount) AS total
     FROM transactions t JOIN categories c ON c.id = t.category_id
     WHERE t.type = 'expense' AND substr(t.date, 1, 7) = ?
     GROUP BY c.id ORDER BY total DESC`,
    month,
  );
}

export async function getTodaySpend(db: SQLiteDatabase, date: string) {
  const row = await db.getFirstAsync<{ total: number }>(
    "SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'expense' AND date = ?",
    date,
  );
  return row?.total ?? 0;
}

export type RecurringRow = {
  id: number;
  amount: number;
  type: TxType;
  note: string | null;
  frequency: string;
  next_run_date: string;
  category_name: string;
  category_icon: string;
  account_name: string;
};

export function getRecurringList(db: SQLiteDatabase) {
  return db.getAllAsync<RecurringRow>(
    `SELECT r.id, r.amount, r.type, r.note, r.frequency, r.next_run_date,
            c.name AS category_name, c.icon AS category_icon, a.name AS account_name
     FROM recurring r
     JOIN categories c ON c.id = r.category_id
     JOIN accounts a ON a.id = r.account_id
     ORDER BY r.next_run_date`,
  );
}

export function addRecurring(
  db: SQLiteDatabase,
  r: {
    amount: number;
    type: TxType;
    categoryId: number;
    accountId: number;
    note?: string;
    frequency: string;
    startDate: string;
  },
) {
  const anchorDay = Number(r.startDate.slice(8, 10));
  return db.runAsync(
    `INSERT INTO recurring (amount, type, category_id, account_id, note, frequency, anchor_day, next_run_date)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    r.amount, r.type, r.categoryId, r.accountId, r.note?.trim() || null, r.frequency, anchorDay, r.startDate,
  );
}

export function deleteRecurring(db: SQLiteDatabase, id: number) {
  return db.runAsync('DELETE FROM recurring WHERE id = ?', id);
}

export type BudgetStatus = {
  id: number;
  category_id: number | null; // null = overall monthly budget
  amount: number;
  name: string | null;
  icon: string | null;
  color: string | null;
  spent: number;
};

/** All budgets with how much has been spent against each in `month` ('YYYY-MM'). */
export function getBudgetStatus(db: SQLiteDatabase, month: string) {
  return db.getAllAsync<BudgetStatus>(
    `SELECT b.id, b.category_id, b.amount, c.name, c.icon, c.color,
            COALESCE((
              SELECT SUM(t.amount) FROM transactions t
              WHERE t.type = 'expense' AND substr(t.date, 1, 7) = ?
                AND (b.category_id IS NULL OR t.category_id = b.category_id)
            ), 0) AS spent
     FROM budgets b LEFT JOIN categories c ON c.id = b.category_id
     ORDER BY b.category_id IS NOT NULL, c.name`,
    month,
  );
}

/** Upsert. NULL categoryId = overall budget (UNIQUE doesn't dedupe NULLs, so use IS). */
export async function setBudget(db: SQLiteDatabase, categoryId: number | null, amount: number) {
  const r = await db.runAsync('UPDATE budgets SET amount = ? WHERE category_id IS ?', amount, categoryId);
  if (r.changes === 0) {
    await db.runAsync('INSERT INTO budgets (category_id, amount) VALUES (?, ?)', categoryId, amount);
  }
}

export function deleteBudget(db: SQLiteDatabase, categoryId: number | null) {
  return db.runAsync('DELETE FROM budgets WHERE category_id IS ?', categoryId);
}

export type MonthTotals = { month: string; expense: number; income: number };

/** Income/expense per month from `fromMonth` onward (months with no activity are absent). */
export function getMonthlyTotals(db: SQLiteDatabase, fromMonth: string) {
  return db.getAllAsync<MonthTotals>(
    `SELECT substr(date, 1, 7) AS month,
            COALESCE(SUM(CASE WHEN type = 'expense' THEN amount END), 0) AS expense,
            COALESCE(SUM(CASE WHEN type = 'income' THEN amount END), 0) AS income
     FROM transactions WHERE substr(date, 1, 7) >= ? GROUP BY month`,
    fromMonth,
  );
}

export type CategoryComparison = { id: number; name: string; icon: string; color: string; cur: number; prev: number };

export function getCategoryComparison(db: SQLiteDatabase, month: string, prevMonth: string) {
  return db.getAllAsync<CategoryComparison>(
    `SELECT c.id, c.name, c.icon, c.color,
            COALESCE(SUM(CASE WHEN substr(t.date, 1, 7) = ? THEN t.amount END), 0) AS cur,
            COALESCE(SUM(CASE WHEN substr(t.date, 1, 7) = ? THEN t.amount END), 0) AS prev
     FROM transactions t JOIN categories c ON c.id = t.category_id
     WHERE t.type = 'expense' AND substr(t.date, 1, 7) IN (?, ?)
     GROUP BY c.id ORDER BY cur DESC, prev DESC`,
    month, prevMonth, month, prevMonth,
  );
}

export type Goal = { id: number; name: string; target_amount: number; saved_amount: number; deadline: string | null };

export function getGoals(db: SQLiteDatabase) {
  return db.getAllAsync<Goal>(
    'SELECT id, name, target_amount, saved_amount, deadline FROM goals ORDER BY (saved_amount >= target_amount), id',
  );
}

export function getGoal(db: SQLiteDatabase, id: number) {
  return db.getFirstAsync<Goal>(
    'SELECT id, name, target_amount, saved_amount, deadline FROM goals WHERE id = ?',
    id,
  );
}

export async function saveGoal(
  db: SQLiteDatabase,
  g: { id: number | null; name: string; target: number; saved: number; deadline: string | null },
) {
  if (g.id === null) {
    await db.runAsync(
      'INSERT INTO goals (name, target_amount, saved_amount, deadline) VALUES (?, ?, ?, ?)',
      g.name, g.target, g.saved, g.deadline,
    );
  } else {
    await db.runAsync(
      'UPDATE goals SET name = ?, target_amount = ?, saved_amount = ?, deadline = ? WHERE id = ?',
      g.name, g.target, g.saved, g.deadline, g.id,
    );
  }
}

export function deleteGoal(db: SQLiteDatabase, id: number) {
  return db.runAsync('DELETE FROM goals WHERE id = ?', id);
}

export type TransactionFull = {
  id: number;
  amount: number;
  type: TxType;
  category_id: number;
  account_id: number;
  date: string;
  note: string | null;
  receipt_uri: string | null;
  receipt_path: string | null;
};

export function getTransaction(db: SQLiteDatabase, id: number) {
  return db.getFirstAsync<TransactionFull>(
    'SELECT id, amount, type, category_id, account_id, date, note, receipt_uri, receipt_path FROM transactions WHERE id = ?',
    id,
  );
}

export function updateTransaction(
  db: SQLiteDatabase,
  id: number,
  tx: {
    amount: number;
    type: TxType;
    categoryId: number;
    accountId: number;
    date: string;
    note?: string;
    receiptUri: string | null;
    receiptPath: string | null;
  },
) {
  return db.runAsync(
    `UPDATE transactions
     SET amount = ?, type = ?, category_id = ?, account_id = ?, date = ?, note = ?, receipt_uri = ?, receipt_path = ?
     WHERE id = ?`,
    tx.amount, tx.type, tx.categoryId, tx.accountId, tx.date, tx.note?.trim() || null, tx.receiptUri, tx.receiptPath, id,
  );
}

/** Every category (both types, including archived), for filters and management screens. */
export function getAllCategories(db: SQLiteDatabase) {
  return db.getAllAsync<Category & { archived: number }>(
    'SELECT id, name, type, icon, color, archived FROM categories ORDER BY archived, type DESC, id',
  );
}

export type AccountType = 'cash' | 'bank' | 'card' | 'upi';
export type AccountWithBalance = Account & { initial_balance: number; archived: number; balance: number };

/** Every account with its live balance: opening balance + income - expenses + transfers in - transfers out. */
export function getAccountBalances(db: SQLiteDatabase) {
  return db.getAllAsync<AccountWithBalance>(
    `SELECT a.id, a.name, a.type, a.icon, a.color, a.initial_balance, a.archived,
       a.initial_balance
       + COALESCE((SELECT SUM(amount) FROM transactions WHERE account_id = a.id AND type = 'income'), 0)
       - COALESCE((SELECT SUM(amount) FROM transactions WHERE account_id = a.id AND type = 'expense'), 0)
       + COALESCE((SELECT SUM(amount) FROM transfers WHERE to_account_id = a.id), 0)
       - COALESCE((SELECT SUM(amount) FROM transfers WHERE from_account_id = a.id), 0) AS balance
     FROM accounts a ORDER BY a.archived, a.id`,
  );
}

export function getAccountById(db: SQLiteDatabase, id: number) {
  return db.getFirstAsync<AccountWithBalance>(
    'SELECT id, name, type, icon, color, initial_balance, archived, 0 AS balance FROM accounts WHERE id = ?',
    id,
  );
}

export async function saveAccount(
  db: SQLiteDatabase,
  a: { id: number | null; name: string; type: AccountType; icon: string; color: string; initialBalance: number },
) {
  if (a.id === null) {
    await db.runAsync(
      'INSERT INTO accounts (name, type, icon, color, initial_balance) VALUES (?, ?, ?, ?, ?)',
      a.name, a.type, a.icon, a.color, a.initialBalance,
    );
  } else {
    await db.runAsync(
      'UPDATE accounts SET name = ?, type = ?, icon = ?, color = ? , initial_balance = ? WHERE id = ?',
      a.name, a.type, a.icon, a.color, a.initialBalance, a.id,
    );
  }
}

/** Accounts are archived, not deleted, because transactions refer to them. */
export function setAccountArchived(db: SQLiteDatabase, id: number, archived: boolean) {
  return db.runAsync('UPDATE accounts SET archived = ? WHERE id = ?', archived ? 1 : 0, id);
}

export function getCategoryById(db: SQLiteDatabase, id: number) {
  return db.getFirstAsync<Category & { archived: number }>(
    'SELECT id, name, type, icon, color, archived FROM categories WHERE id = ?',
    id,
  );
}

export async function saveCategory(
  db: SQLiteDatabase,
  c: { id: number | null; name: string; type: TxType; icon: string; color: string },
) {
  if (c.id === null) {
    await db.runAsync('INSERT INTO categories (name, type, icon, color) VALUES (?, ?, ?, ?)', c.name, c.type, c.icon, c.color);
  } else {
    // `type` is fixed once transactions exist, so it is deliberately not updated here.
    await db.runAsync('UPDATE categories SET name = ?, icon = ?, color = ? WHERE id = ?', c.name, c.icon, c.color, c.id);
  }
}

export function setCategoryArchived(db: SQLiteDatabase, id: number, archived: boolean) {
  return db.runAsync('UPDATE categories SET archived = ? WHERE id = ?', archived ? 1 : 0, id);
}

export type TransferRow = {
  id: number;
  amount: number;
  date: string;
  note: string | null;
  from_name: string;
  from_icon: string;
  to_name: string;
  to_icon: string;
};

export function getTransfers(db: SQLiteDatabase, limit = 20) {
  return db.getAllAsync<TransferRow>(
    `SELECT t.id, t.amount, t.date, t.note,
            f.name AS from_name, f.icon AS from_icon, a.name AS to_name, a.icon AS to_icon
     FROM transfers t
     JOIN accounts f ON f.id = t.from_account_id
     JOIN accounts a ON a.id = t.to_account_id
     ORDER BY t.date DESC, t.id DESC LIMIT ?`,
    limit,
  );
}

export function addTransfer(
  db: SQLiteDatabase,
  t: { amount: number; fromId: number; toId: number; date: string; note?: string },
) {
  return db.runAsync(
    'INSERT INTO transfers (amount, from_account_id, to_account_id, date, note) VALUES (?, ?, ?, ?, ?)',
    t.amount, t.fromId, t.toId, t.date, t.note?.trim() || null,
  );
}

export function deleteTransfer(db: SQLiteDatabase, id: number) {
  return db.runAsync('DELETE FROM transfers WHERE id = ?', id);
}
