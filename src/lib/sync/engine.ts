import type { SQLiteDatabase } from 'expo-sqlite';

import { supabase } from '@/lib/supabase';

import {
  applyRemote,
  getState,
  selectRowsToPush,
  setState,
  type Db,
  type RemoteRow,
} from './local.ts';
import { downloadReceipts, uploadReceipts } from './receipts-sync.ts';
import { getActiveSpaceId, switchSpaceLocal } from './spaces-local.ts';
import { specsFor, type TableSpec } from './tables.ts';

export type SyncResult = { pulled: number; pushed: number; photos: number; photoFailures: number; at: string };

const PUSH_BATCH = 200; // rows per request; also keeps rows sharing a server timestamp well under PULL_PAGE
const PULL_PAGE = 1000;
const MAX_PAGES = 200;

async function pullTable(db: Db, spec: TableSpec, spaceId: string): Promise<number> {
  const key = `pull_${spec.name}`;
  let cursor = await getState(db, key);
  let applied = 0;

  for (let page = 0; page < MAX_PAGES; page++) {
    let query = supabase!
      .from(spec.name)
      .select('*')
      .eq('space_id', spaceId)
      .order('server_updated_at', { ascending: true })
      .order('id', { ascending: true })
      .limit(PULL_PAGE);
    // `gte` (not `gt`): rows written together share one timestamp, and a page boundary could split them.
    // Re-reading the boundary rows is harmless because applying is idempotent.
    if (cursor) query = query.gte('server_updated_at', cursor);

    const { data, error } = await query;
    if (error) throw new Error(`Download failed (${spec.name}): ${error.message}`);
    if (!data || data.length === 0) break;

    // Don't hold a transaction open across the network call above, only across this local write.
    await (db as SQLiteDatabase).withTransactionAsync(async () => {
      for (const row of data as RemoteRow[]) {
        if (await applyRemote(db, spec, row)) applied++;
      }
    });

    const last = String(data[data.length - 1].server_updated_at);
    const stuck = last === cursor && data.length === PULL_PAGE;
    cursor = last;
    await setState(db, key, cursor);
    if (data.length < PULL_PAGE || stuck) break;
  }
  return applied;
}

async function pushTable(db: Db, spec: TableSpec, spaceId: string, since: string): Promise<number> {
  let pushed = 0;

  // `user_id` is deliberately not sent: the server stamps the author on insert and leaves it alone on update.
  const rows = await selectRowsToPush(db, spec, since);
  for (let i = 0; i < rows.length; i += PUSH_BATCH) {
    const batch = rows.slice(i, i + PUSH_BATCH).map((r) => ({ ...r, space_id: spaceId, deleted: false }));
    const { error } = await supabase!.from(spec.name).upsert(batch, { onConflict: 'space_id,id' });
    if (error) throw new Error(`Upload failed (${spec.name}): ${error.message}`);
    pushed += batch.length;
  }

  const tombs = await db.getAllAsync<{ uuid: string; deleted_at: string }>(
    'SELECT uuid, deleted_at FROM sync_tombstones WHERE table_name = ?',
    spec.name,
  );
  for (let i = 0; i < tombs.length; i += PUSH_BATCH) {
    const batch = tombs.slice(i, i + PUSH_BATCH);
    const { error } = await supabase!.from(spec.name).upsert(
      batch.map((t) => ({ space_id: spaceId, id: t.uuid, updated_at: t.deleted_at, deleted: true })),
      { onConflict: 'space_id,id' },
    );
    if (error) throw new Error(`Upload failed (${spec.name} deletes): ${error.message}`);
    for (const t of batch) {
      // Only clear a tombstone that hasn't been replaced by a newer delete while we were uploading.
      await db.runAsync(
        'DELETE FROM sync_tombstones WHERE table_name = ? AND uuid = ? AND deleted_at = ?',
        spec.name,
        t.uuid,
        t.deleted_at,
      );
    }
    pushed += batch.length;
  }
  return pushed;
}

async function runSync(db: Db): Promise<SyncResult> {
  if (!supabase) throw new Error('Cloud sync is not set up yet.');
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error('Sign in to sync.');
  const userId = data.session.user.id;

  // A different account than last time: forget old cursors so this phone's data merges in fully.
  if ((await getState(db, 'user_id')) !== userId) {
    await db.runAsync("DELETE FROM sync_state WHERE key != 'user_id'");
    await setState(db, 'user_id', userId);
  }

  // Which space? Personal unless a household was joined. If that household has since been deleted (or this
  // account removed from it), quietly fall back to personal rather than failing every sync from now on.
  let spaceId = await getActiveSpaceId(db, userId);
  if (spaceId !== userId) {
    const { data: mine, error } = await supabase.rpc('my_spaces');
    if (error) throw new Error(`Could not check your household: ${error.message}`);
    if (!(mine as { id: string }[] | null)?.some((s) => s.id === spaceId)) {
      spaceId = userId;
      await switchSpaceLocal(db, userId);
    }
  }
  if (spaceId === userId && (await getState(db, 'personal_ready')) !== userId) {
    // New accounts normally get their personal space from a server trigger; this covers the case where it could not be installed.
    const { error } = await supabase.rpc('ensure_personal_space');
    if (error) throw new Error(`Could not set up your cloud space: ${error.message}. Have you run supabase/002_phase3.sql?`);
    await setState(db, 'personal_ready', userId);
  }

  const startedAt = new Date().toISOString();
  const since = (await getState(db, 'last_push')) ?? '';
  const specs = specsFor(spaceId === userId);

  // Pull first: the server accepts whatever it is sent, so this phone must hold the newest
  // version of each row *before* pushing, or a stale edit could overwrite a newer one.
  let pulled = 0;
  for (const spec of specs) pulled += await pullTable(db, spec, spaceId);

  // Photos go up *before* the rows are pushed, so a new receipt_path travels with its transaction,
  // and come down *after* the pull and push, once this phone knows which photos exist.
  const up = await uploadReceipts(db, spaceId);

  let pushed = 0;
  for (const spec of specs) pushed += await pushTable(db, spec, spaceId, since);

  const down = await downloadReceipts(db);

  await setState(db, 'last_push', startedAt);
  const at = new Date().toISOString();
  await setState(db, 'last_sync', at);
  return { pulled, pushed, photos: up.uploaded + down.downloaded, photoFailures: up.failed + down.failed, at };
}

let running: Promise<SyncResult> | null = null;

/** Syncs now. Overlapping calls share one run. */
export function syncNow(db: SQLiteDatabase): Promise<SyncResult> {
  if (!running) {
    running = runSync(db).finally(() => {
      running = null;
    });
  }
  return running;
}

export function getLastSync(db: SQLiteDatabase): Promise<string | null> {
  return getState(db, 'last_sync');
}
