// Local bookkeeping for receipt-photo sync (the network half is receipts-sync.ts). Plain TypeScript with
// relative `.ts` imports, so tests/ can run it under Node.
//
// A transaction has two receipt columns:
//   receipt_uri  - where the photo file is ON THIS PHONE. Never synced.
//   receipt_path - where the photo is in cloud storage ("<space id>/<transaction uuid>.jpg"). Synced.
import type { Db } from './local.ts';

export type ReceiptRow = { id: number; uuid: string; receipt_uri: string | null; receipt_path: string | null };

/** Photos on this phone that the cloud does not have yet, or has only under a different space (after joining a household). */
export function receiptsToUpload(db: Db, spaceId: string): Promise<ReceiptRow[]> {
  return db.getAllAsync<ReceiptRow>(
    `SELECT id, uuid, receipt_uri, receipt_path FROM transactions
      WHERE receipt_uri IS NOT NULL AND uuid IS NOT NULL
        AND (receipt_path IS NULL OR receipt_path NOT LIKE ?)`,
    `${spaceId}/%`,
  );
}

/** Transactions whose photo is in the cloud. The caller checks which of them are missing a file on this phone. */
export function receiptsInCloud(db: Db): Promise<ReceiptRow[]> {
  return db.getAllAsync<ReceiptRow>(
    'SELECT id, uuid, receipt_uri, receipt_path FROM transactions WHERE receipt_path IS NOT NULL AND uuid IS NOT NULL',
  );
}

/** A real change to the transaction (it must reach the other phones), so this refreshes `updated_at`. */
export function markReceiptUploaded(db: Db, id: number, path: string) {
  return db.runAsync('UPDATE transactions SET receipt_path = ? WHERE id = ?', path, id);
}

/** Only a fact about this phone; the v5 trigger deliberately does not treat it as an edit. */
export function markReceiptDownloaded(db: Db, id: number, uri: string) {
  return db.runAsync('UPDATE transactions SET receipt_uri = ? WHERE id = ?', uri, id);
}

const TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.heic': 'image/heic',
};

/** ".JPG" -> ".jpg"; anything unexpected becomes ".jpg" so a stray name can never shape the storage path. */
export function extensionOf(uriOrName: string): string {
  const m = /(\.[A-Za-z0-9]{3,4})$/.exec(uriOrName.split('?')[0]);
  const ext = m ? m[1].toLowerCase() : '.jpg';
  return ext in TYPES ? ext : '.jpg';
}

export const contentTypeFor = (ext: string): string => TYPES[ext] ?? 'image/jpeg';

/** Where one transaction's photo lives in cloud storage. The first folder is the space, which is what storage access rules check. */
export const receiptObjectPath = (spaceId: string, txUuid: string, ext: string): string =>
  // In a household, other members can write rows, so a uuid is untrusted text: keep it to safe characters.
  `${spaceId}/${txUuid.replace(/[^A-Za-z0-9_-]/g, '_')}${ext}`;
