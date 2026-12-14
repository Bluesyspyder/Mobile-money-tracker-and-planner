// Bill splitting: people, shared expenses, balances and settlements.
// Takes a minimal `TxDb` rather than expo-sqlite directly so tests/ can run it on node:sqlite.
//
// Sign convention everywhere: a positive balance means THEY OWE YOU; negative means YOU OWE THEM.
// In shared_expenses.paid_by_person_id and shared_splits.person_id, NULL means "me".
import type { Db, TxDb } from '../lib/sync/local.ts';
import { unassigned } from '../lib/splits.ts';

export type { TxDb };

export type Person = { id: number; name: string };
export type PersonBalance = Person & { balance: number };

export type Split = { personId: number | null; share: number };

export type SharedExpenseInput = {
  description: string;
  amount: number;
  paidByPersonId: number | null;
  date: string;
  splits: Split[];
  /** When set, my share is also logged as an ordinary expense so reports show what the outing really cost me. */
  myExpense?: { categoryId: number; accountId: number } | null;
};

export type LedgerEntry = {
  kind: 'expense' | 'settlement';
  id: number;
  title: string;
  date: string;
  /** Change to "they owe me" caused by this entry. */
  delta: number;
  total: number;
};

export type RecentShared = {
  id: number;
  description: string;
  amount: number;
  date: string;
  paid_by: string | null;
  my_share: number | null;
  people: number;
};

export function getPeople(db: Db): Promise<Person[]> {
  return db.getAllAsync<Person>('SELECT id, name FROM people WHERE archived = 0 ORDER BY name COLLATE NOCASE');
}

/** Adds a person, or brings back an archived one with the same name instead of creating a twin. */
export async function addPerson(db: Db, name: string): Promise<number> {
  const clean = name.trim();
  if (!clean) throw new Error('A name is required');
  const existing = await db.getFirstAsync<{ id: number }>(
    'SELECT id FROM people WHERE name = ? COLLATE NOCASE LIMIT 1',
    clean,
  );
  if (existing) {
    await db.runAsync('UPDATE people SET archived = 0 WHERE id = ?', existing.id);
    return existing.id;
  }
  const res = (await db.runAsync('INSERT INTO people (name) VALUES (?)', clean)) as { lastInsertRowId: number };
  return Number(res.lastInsertRowId);
}

export function archivePerson(db: Db, id: number) {
  return db.runAsync('UPDATE people SET archived = 1 WHERE id = ?', id);
}

const BALANCE_SQL = `
  COALESCE((SELECT SUM(s.share) FROM shared_splits s JOIN shared_expenses e ON e.id = s.shared_expense_id
            WHERE s.person_id = p.id AND e.paid_by_person_id IS NULL), 0)
  - COALESCE((SELECT SUM(s.share) FROM shared_splits s JOIN shared_expenses e ON e.id = s.shared_expense_id
              WHERE s.person_id IS NULL AND e.paid_by_person_id = p.id), 0)
  - COALESCE((SELECT SUM(amount) FROM settlements WHERE person_id = p.id AND direction = 'received'), 0)
  + COALESCE((SELECT SUM(amount) FROM settlements WHERE person_id = p.id AND direction = 'paid'), 0)
`;

export function getBalances(db: Db): Promise<PersonBalance[]> {
  return db.getAllAsync<PersonBalance>(
    `SELECT p.id, p.name, ${BALANCE_SQL} AS balance FROM people p WHERE p.archived = 0 ORDER BY p.name COLLATE NOCASE`,
  );
}

export async function getBalance(db: Db, personId: number): Promise<PersonBalance | null> {
  return db.getFirstAsync<PersonBalance>(`SELECT p.id, p.name, ${BALANCE_SQL} AS balance FROM people p WHERE p.id = ?`, personId);
}

/** Every expense and settlement that moved money between me and one person; the deltas sum to their balance. */
export function getLedger(db: Db, personId: number): Promise<LedgerEntry[]> {
  return db.getAllAsync<LedgerEntry>(
    `SELECT 'expense' AS kind, e.id AS id, e.description AS title, e.date AS date, s.share AS delta, e.amount AS total
       FROM shared_splits s JOIN shared_expenses e ON e.id = s.shared_expense_id
      WHERE s.person_id = ? AND e.paid_by_person_id IS NULL
     UNION ALL
     SELECT 'expense', e.id, e.description, e.date, -s.share, e.amount
       FROM shared_splits s JOIN shared_expenses e ON e.id = s.shared_expense_id
      WHERE s.person_id IS NULL AND e.paid_by_person_id = ?
     UNION ALL
     SELECT 'settlement', st.id,
            CASE st.direction WHEN 'received' THEN 'Paid you back' ELSE 'You paid them' END,
            st.date,
            CASE st.direction WHEN 'received' THEN -st.amount ELSE st.amount END,
            st.amount
       FROM settlements st WHERE st.person_id = ?
     ORDER BY date DESC, kind, id DESC`,
    personId, personId, personId,
  );
}

export function getRecentShared(db: Db, limit = 20): Promise<RecentShared[]> {
  return db.getAllAsync<RecentShared>(
    `SELECT e.id, e.description, e.amount, e.date, p.name AS paid_by,
            (SELECT share FROM shared_splits WHERE shared_expense_id = e.id AND person_id IS NULL) AS my_share,
            (SELECT COUNT(*) FROM shared_splits WHERE shared_expense_id = e.id) AS people
       FROM shared_expenses e LEFT JOIN people p ON p.id = e.paid_by_person_id
      ORDER BY e.date DESC, e.id DESC LIMIT ?`,
    limit,
  );
}

/** Throws a user-readable Error for anything that would make the books not add up. */
export function validateSharedExpense(input: SharedExpenseInput): void {
  if (!input.description.trim()) throw new Error('Add a description');
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw new Error('Enter a valid amount');
  if (input.splits.length === 0) throw new Error('Pick at least one person to split with');
  const seen = new Set<number | null>();
  for (const s of input.splits) {
    if (seen.has(s.personId)) throw new Error('Someone is listed twice');
    seen.add(s.personId);
    if (!Number.isInteger(s.share) || s.share < 0) throw new Error('Shares must be zero or more');
  }
  const diff = unassigned(input.amount, input.splits.map((s) => s.share));
  if (diff !== 0) throw new Error(diff > 0 ? 'The shares add up to less than the total' : 'The shares add up to more than the total');
  // If a friend paid and I am not part of it, this expense says nothing about me.
  if (input.paidByPersonId !== null && !seen.has(null)) throw new Error('Include yourself, or choose yourself as the payer');
}

/** Saves the expense, its splits and (optionally) my share as a normal expense, all or nothing. */
export async function addSharedExpense(db: TxDb, input: SharedExpenseInput): Promise<number> {
  validateSharedExpense(input);
  let id = 0;
  await db.withTransactionAsync(async () => {
    const res = (await db.runAsync(
      'INSERT INTO shared_expenses (description, amount, paid_by_person_id, date) VALUES (?, ?, ?, ?)',
      input.description.trim(), input.amount, input.paidByPersonId, input.date,
    )) as { lastInsertRowId: number };
    id = Number(res.lastInsertRowId);
    for (const s of input.splits) {
      await db.runAsync('INSERT INTO shared_splits (shared_expense_id, person_id, share) VALUES (?, ?, ?)', id, s.personId, s.share);
    }
    const mine = input.splits.find((s) => s.personId === null)?.share ?? 0;
    if (input.myExpense && mine > 0) {
      await db.runAsync(
        "INSERT INTO transactions (amount, type, category_id, account_id, date, note) VALUES (?, 'expense', ?, ?, ?, ?)",
        mine, input.myExpense.categoryId, input.myExpense.accountId, input.date, `Split: ${input.description.trim()}`,
      );
    }
  });
  return id;
}

/** Removes the shared expense and its splits. A "my share" expense logged earlier is a normal transaction and stays. */
export function deleteSharedExpense(db: Db, id: number) {
  return db.runAsync('DELETE FROM shared_expenses WHERE id = ?', id);
}

export function addSettlement(
  db: Db,
  s: { personId: number; amount: number; direction: 'received' | 'paid'; date: string; note?: string },
) {
  if (!Number.isInteger(s.amount) || s.amount <= 0) throw new Error('Enter a valid amount');
  return db.runAsync(
    'INSERT INTO settlements (person_id, amount, direction, date, note) VALUES (?, ?, ?, ?, ?)',
    s.personId, s.amount, s.direction, s.date, s.note?.trim() || null,
  );
}

export function deleteSettlement(db: Db, id: number) {
  return db.runAsync('DELETE FROM settlements WHERE id = ?', id);
}
