import { shouldApplyRemote } from './conflicts.ts';
import { TABLE_SPECS, type TableSpec } from './tables.ts';

/** The slice of expo-sqlite's database API that sync needs (also implemented by a Node adapter in tests). */
export interface Db {
  getFirstAsync<T>(sql: string, ...params: unknown[]): Promise<T | null>;
  getAllAsync<T>(sql: string, ...params: unknown[]): Promise<T[]>;
  runAsync(sql: string, ...params: unknown[]): Promise<unknown>;
}

/** A `Db` that can also run several statements as one all-or-nothing unit. */
export type TxDb = Db & { withTransactionAsync(task: () => Promise<void>): Promise<void> };

export type RemoteRow = Record<string, unknown> & { id: string; updated_at: string; deleted?: boolean };
export type PushRow = Record<string, unknown> & { id: string; updated_at: string };

/** Postgres returns "…+00:00"; the phone stores "…Z". Normalise so string comparison is valid. */
export const normalizeTime = (s: string) => new Date(s).toISOString();

export async function getState(db: Db, key: string): Promise<string | null> {
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM sync_state WHERE key = ?', key);
  return row?.value ?? null;
}

export async function setState(db: Db, key: string, value: string): Promise<void> {
  await db.runAsync(
    'INSERT INTO sync_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    key,
    value,
  );
}

/** Live rows edited at or after `since`, shaped for the server (foreign keys replaced by parent uuids). */
export function selectRowsToPush(db: Db, spec: TableSpec, since: string): Promise<PushRow[]> {
  const refCols = spec.refs.map(
    (r) => `(SELECT p.uuid FROM ${r.table} p WHERE p.id = t.${r.column}) AS ${r.column}`,
  );
  const cols = ['t.uuid AS id', 't.updated_at', ...spec.fields.map((f) => `t.${f}`), ...refCols].join(', ');
  return db.getAllAsync<PushRow>(`SELECT ${cols} FROM ${spec.name} t WHERE t.updated_at >= ?`, since);
}

/**
 * Applies one row pulled from the server. Returns true if the phone's data changed.
 * Never throws for bad/unmatched rows: they are skipped so one bad row can't block a sync.
 */
export async function applyRemote(db: Db, spec: TableSpec, r: RemoteRow): Promise<boolean> {
  try {
    const uuid = r.id;
    const remoteUpdatedAt = normalizeTime(r.updated_at);
    const remoteDeleted = r.deleted === true;

    const local = await db.getFirstAsync<{ id: number; updated_at: string }>(
      `SELECT id, updated_at FROM ${spec.name} WHERE uuid = ?`,
      uuid,
    );
    const tomb = await db.getFirstAsync<{ deleted_at: string }>(
      'SELECT deleted_at FROM sync_tombstones WHERE table_name = ? AND uuid = ?',
      spec.name,
      uuid,
    );

    const apply = shouldApplyRemote({
      localUpdatedAt: local?.updated_at ?? null,
      localDeletedAt: tomb?.deleted_at ?? null,
      remoteUpdatedAt,
      remoteDeleted,
    });
    if (!apply) return false;

    if (remoteDeleted) {
      // Accounts/categories are archived, never deleted, and transactions point at them.
      if (spec.name === 'accounts' || spec.name === 'categories') return false;
      if (local) await db.runAsync(`DELETE FROM ${spec.name} WHERE uuid = ?`, uuid);
      // The delete came *from* the server, so there is nothing to push back.
      await db.runAsync('DELETE FROM sync_tombstones WHERE table_name = ? AND uuid = ?', spec.name, uuid);
      return local !== null;
    }

    const refValues: (number | null)[] = [];
    for (const ref of spec.refs) {
      const parentUuid = r[ref.column] as string | null | undefined;
      if (parentUuid == null) {
        refValues.push(null);
        continue;
      }
      const parent = await db.getFirstAsync<{ id: number }>(`SELECT id FROM ${ref.table} WHERE uuid = ?`, parentUuid);
      if (!parent) return false; // parent unknown on this phone; skip rather than break the sync
      refValues.push(parent.id);
    }

    const cols = [...spec.fields, ...spec.refs.map((x) => x.column)];
    const values = [...spec.fields.map((f) => (r[f] ?? null) as unknown), ...refValues];

    if (local) {
      await db.runAsync(
        `UPDATE ${spec.name} SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = ? WHERE id = ?`,
        ...values,
        remoteUpdatedAt,
        local.id,
      );
    } else {
      await db.runAsync(
        `INSERT INTO ${spec.name} (uuid, updated_at, ${cols.join(', ')}) VALUES (?, ?, ${cols.map(() => '?').join(', ')})`,
        uuid,
        remoteUpdatedAt,
        ...values,
      );
      // We now hold this row again, so any older local-delete record for it is obsolete.
      await db.runAsync('DELETE FROM sync_tombstones WHERE table_name = ? AND uuid = ?', spec.name, uuid);
    }
    return true;
  } catch {
    return false;
  }
}

export { TABLE_SPECS };
