// Relative `.ts` imports (not '@/…') so tests/ can run this file under Node.
import { NOW_SQL } from '../db/migrations.ts';
import { toISODate } from './money.ts';
import type { TxDb } from './sync/local.ts';

export type Frequency = 'daily' | 'weekly' | 'monthly' | 'yearly';
export const FREQUENCIES: Frequency[] = ['daily', 'weekly', 'monthly', 'yearly'];

/**
 * The date after `iso` for a rule. Monthly/yearly rules snap back to `anchorDay`
 * after short months (31 Jan -> 28 Feb -> 31 Mar), so dates don't drift.
 */
export function nextRunDate(iso: string, freq: Frequency, anchorDay: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  switch (freq) {
    case 'daily':
      return toISODate(new Date(y, m - 1, d + 1));
    case 'weekly':
      return toISODate(new Date(y, m - 1, d + 7));
    case 'monthly': {
      const lastDay = new Date(y, m + 1, 0).getDate(); // last day of the *next* month
      return toISODate(new Date(y, m, Math.min(anchorDay, lastDay)));
    }
    case 'yearly': {
      const lastDay = new Date(y + 1, m, 0).getDate(); // handles 29 Feb
      return toISODate(new Date(y + 1, m - 1, Math.min(anchorDay, lastDay)));
    }
  }
}

/**
 * The id of the transaction a rule creates for one date. It depends only on the rule and the date, so two phones
 * that both notice the same rent is due create the *same* transaction, and syncing merges them instead of
 * leaving two copies.
 */
export const recurringTxUuid = (ruleUuid: string, date: string) => `rec-${ruleUuid}-${date}`;

type DueRule = {
  id: number;
  uuid: string | null;
  amount: number;
  type: 'expense' | 'income';
  category_id: number;
  account_id: number;
  note: string | null;
  frequency: Frequency;
  anchor_day: number;
  next_run_date: string;
};

let running: Promise<number> | null = null;

/**
 * Creates a transaction for every occurrence of every rule that is due up to today
 * (catching up if the app wasn't opened for a while). Returns how many were created.
 * Calls overlap-safe: a second call while one is running just awaits the first.
 */
export function processDueRecurring(db: TxDb, today = toISODate()): Promise<number> {
  if (running) return running;
  running = (async () => {
    const rules = await db.getAllAsync<DueRule>('SELECT * FROM recurring WHERE next_run_date <= ?', today);
    let created = 0;
    for (const r of rules) {
      await db.withTransactionAsync(async () => {
        let next = r.next_run_date;
        for (let guard = 0; next <= today && guard < 1000; guard++) {
          // OR IGNORE: if another phone already created this occurrence and it has synced here, skip it.
          const res = (await db.runAsync(
            `INSERT OR IGNORE INTO transactions
               (amount, type, category_id, account_id, date, note, recurring_id, source, uuid, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'recurring', ?, ${NOW_SQL})`,
            r.amount, r.type, r.category_id, r.account_id, next, r.note, r.id,
            r.uuid ? recurringTxUuid(r.uuid, next) : null,
          )) as { changes: number };
          created += res.changes;
          next = nextRunDate(next, r.frequency, r.anchor_day);
        }
        await db.runAsync('UPDATE recurring SET next_run_date = ? WHERE id = ?', next, r.id);
      });
    }
    return created;
  })().finally(() => {
    running = null;
  });
  return running;
}
