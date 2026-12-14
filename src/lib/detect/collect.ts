import type { SQLiteDatabase } from 'expo-sqlite';

import { drainQueue } from '../../../modules/money-notifications';
import { countPendingDetected, ingestQueued, pruneDetected } from './store';

/**
 * Moves whatever the notification listener queued (it keeps running while the app is closed) into the
 * inbox, and returns how many payments are waiting for a decision. Safe to call often and from several
 * places at once: draining is atomic on the native side and duplicates are ignored on this side.
 */
export async function collectDetected(db: SQLiteDatabase): Promise<number> {
  try {
    const items = drainQueue();
    if (items.length > 0) await ingestQueued(db, items);
    await pruneDetected(db);
  } catch {
    // Detection is a convenience; it must never break opening the app.
  }
  return countPendingDetected(db);
}
