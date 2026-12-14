// Storage for detected payments. Takes a minimal `Db` (not expo-sqlite directly) so tests can run it on node:sqlite.
import type { Db } from '../sync/local.ts';
import { parsePayment } from './parser.ts';

export type QueuedNotification = { package: string; title: string; text: string; postTime: number };

export type DetectedRow = {
  id: number;
  source: string;
  amount: number;
  type: 'expense' | 'income';
  merchant: string | null;
  suggested_category: string | null;
  suggested_account: string | null;
  raw_text: string | null;
  posted_at: number;
  status: 'pending' | 'accepted' | 'dismissed';
};

/** One payment often shows up twice (the UPI app, then the bank SMS). Within this window it is one payment. */
export const DEDUPE_WINDOW_MS = 10 * 60 * 1000;
/** Resolved rows are kept this long so late duplicates are still recognised, then dropped. */
export const KEEP_MS = 30 * 24 * 60 * 60 * 1000;

/** Cheap, stable string hash (djb2). Not security-related: it only has to tell notifications apart. */
function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

export const fingerprintOf = (n: QueuedNotification) => `${n.package}|${n.postTime}|${hash(`${n.title}\n${n.text}`)}`;

/**
 * Turns queued notifications into pending rows. Anything that does not parse as a completed payment,
 * or that duplicates something already seen, is silently dropped. Returns how many new rows were added.
 */
export async function ingestQueued(db: Db, items: QueuedNotification[]): Promise<number> {
  let added = 0;
  // In order, one at a time: a later item in the same batch must see the rows its predecessors added.
  for (const n of items) {
    const parsed = parsePayment(n.title, n.text);
    if (!parsed) continue;

    const fingerprint = fingerprintOf(n);
    const duplicate = await db.getFirstAsync<{ id: number }>(
      `SELECT id FROM detected_payments
       WHERE fingerprint = ? OR (amount = ? AND type = ? AND ABS(posted_at - ?) <= ?)
       LIMIT 1`,
      fingerprint, parsed.amount, parsed.type, n.postTime, DEDUPE_WINDOW_MS,
    );
    if (duplicate) continue;

    await db.runAsync(
      `INSERT INTO detected_payments
         (fingerprint, source, amount, type, merchant, suggested_category, suggested_account, raw_text, posted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      fingerprint, n.package, parsed.amount, parsed.type, parsed.merchant,
      parsed.suggestedCategory, parsed.suggestedAccount,
      `${n.title}\n${n.text}`.slice(0, 400), n.postTime,
    );
    added++;
  }
  return added;
}

export function getPendingDetected(db: Db): Promise<DetectedRow[]> {
  return db.getAllAsync<DetectedRow>(
    "SELECT * FROM detected_payments WHERE status = 'pending' ORDER BY posted_at DESC",
  );
}

export async function countPendingDetected(db: Db): Promise<number> {
  const row = await db.getFirstAsync<{ n: number }>(
    "SELECT COUNT(*) AS n FROM detected_payments WHERE status = 'pending'",
  );
  return row?.n ?? 0;
}

export function getDetected(db: Db, id: number): Promise<DetectedRow | null> {
  return db.getFirstAsync<DetectedRow>('SELECT * FROM detected_payments WHERE id = ?', id);
}

/** Marks a row done and wipes the raw message text, which can contain account numbers. */
export async function resolveDetected(db: Db, id: number, status: 'accepted' | 'dismissed'): Promise<void> {
  await db.runAsync('UPDATE detected_payments SET status = ?, raw_text = NULL WHERE id = ?', status, id);
}

export async function dismissAllDetected(db: Db): Promise<void> {
  await db.runAsync("UPDATE detected_payments SET status = 'dismissed', raw_text = NULL WHERE status = 'pending'");
}

export async function pruneDetected(db: Db, now: number = Date.now()): Promise<void> {
  await db.runAsync('DELETE FROM detected_payments WHERE posted_at < ?', now - KEEP_MS);
}
