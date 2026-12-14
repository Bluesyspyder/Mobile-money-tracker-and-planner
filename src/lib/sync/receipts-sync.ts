// Moves receipt photos between this phone and a private Supabase Storage bucket ("receipts").
// A failed photo never fails the whole sync: it is counted and retried next time.
import { Directory, File, Paths } from 'expo-file-system';

import { supabase } from '@/lib/supabase';

import type { Db } from './local.ts';
import {
  contentTypeFor,
  extensionOf,
  markReceiptDownloaded,
  markReceiptUploaded,
  receiptObjectPath,
  receiptsInCloud,
  receiptsToUpload,
} from './receipts-local.ts';

const BUCKET = 'receipts';

export type ReceiptSyncResult = { uploaded: number; downloaded: number; failed: number };

/** Sends photos the cloud does not have yet. Run before pushing rows, so the new `receipt_path` goes up with them. */
export async function uploadReceipts(db: Db, spaceId: string): Promise<Pick<ReceiptSyncResult, 'uploaded' | 'failed'>> {
  let uploaded = 0;
  let failed = 0;
  for (const r of await receiptsToUpload(db, spaceId)) {
    try {
      const file = new File(r.receipt_uri as string);
      if (!file.exists) continue; // the photo is gone from this phone; there is nothing to send
      const ext = extensionOf(r.receipt_uri as string);
      const path = receiptObjectPath(spaceId, r.uuid, ext);
      const { error } = await supabase!.storage
        .from(BUCKET)
        .upload(path, await file.bytes(), { contentType: contentTypeFor(ext), upsert: true });
      if (error) throw error;
      await markReceiptUploaded(db, r.id, path);
      uploaded++;
    } catch {
      failed++;
    }
  }
  return { uploaded, failed };
}

/** Fetches photos that other phones uploaded (or that this phone lost, e.g. after restoring on a new one). */
export async function downloadReceipts(db: Db): Promise<Pick<ReceiptSyncResult, 'downloaded' | 'failed'>> {
  let downloaded = 0;
  let failed = 0;
  let dir: Directory | null = null;
  for (const r of await receiptsInCloud(db)) {
    try {
      if (r.receipt_uri && new File(r.receipt_uri).exists) continue;
      if (!dir) {
        dir = new Directory(Paths.document, 'receipts');
        dir.create({ intermediates: true, idempotent: true });
      }
      const { data, error } = await supabase!.storage.from(BUCKET).createSignedUrl(r.receipt_path as string, 120);
      if (error || !data) throw error ?? new Error('no url');
      // Named from this phone's own row id, never from remote text.
      const dest = new File(dir, `receipt-sync-${r.id}${extensionOf(r.receipt_path as string)}`);
      if (dest.exists) dest.delete();
      const saved = await File.downloadFileAsync(data.signedUrl, dest);
      await markReceiptDownloaded(db, r.id, saved.uri);
      downloaded++;
    } catch {
      failed++;
    }
  }
  return { downloaded, failed };
}
