import { getRandomBytes } from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import type { SQLiteDatabase } from 'expo-sqlite';

import { getTransactions } from '@/db/queries';
import { decryptText, encryptText, isEncryptedBackup } from '@/lib/backup-crypto';
import { toISODate } from '@/lib/money';

/** Whitelist of restorable tables and columns (also keeps untrusted backup files from injecting SQL). */
const TABLES = {
  accounts: ['id', 'name', 'type', 'initial_balance', 'icon', 'color', 'archived'],
  categories: ['id', 'name', 'type', 'icon', 'color', 'is_default', 'archived'],
  transactions: ['id', 'amount', 'type', 'category_id', 'account_id', 'date', 'note', 'receipt_uri', 'receipt_path', 'recurring_id', 'source', 'created_at'],
  budgets: ['id', 'category_id', 'amount'],
  recurring: ['id', 'amount', 'type', 'category_id', 'account_id', 'note', 'frequency', 'anchor_day', 'next_run_date'],
  goals: ['id', 'name', 'target_amount', 'saved_amount', 'deadline'],
  transfers: ['id', 'amount', 'from_account_id', 'to_account_id', 'date', 'note'],
  people: ['id', 'name', 'archived'],
  shared_expenses: ['id', 'description', 'amount', 'paid_by_person_id', 'date'],
  shared_splits: ['id', 'shared_expense_id', 'person_id', 'share'],
  settlements: ['id', 'person_id', 'amount', 'direction', 'date', 'note'],
} as const;
type TableName = keyof typeof TABLES;
/** Backups also carry each row's sync id and edit time, so a restore keeps its identity in the cloud. */
const columnsOf = (t: TableName): string[] => [...TABLES[t], 'uuid', 'updated_at'];
/** Parents before children so foreign keys hold while inserting. */
const INSERT_ORDER: TableName[] = [
  'accounts',
  'categories',
  'transactions',
  'budgets',
  'recurring',
  'goals',
  'transfers',
  'people',
  'shared_expenses',
  'shared_splits',
  'settlements',
];
/** Present in every backup ever made; tables added later may be missing from old backups. */
const REQUIRED_TABLES: TableName[] = ['accounts', 'categories', 'transactions', 'budgets', 'recurring', 'goals'];

async function shareTextFile(filename: string, content: string, mimeType: string, dialogTitle: string) {
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device.');
  const file = new File(Paths.cache, filename);
  if (file.exists) file.delete();
  file.create();
  await file.write(content);
  await Sharing.shareAsync(file.uri, { mimeType, dialogTitle });
}

function csvCell(value: string): string {
  // Leading = + - @ can run as a formula when opened in a spreadsheet; neutralise it.
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export async function shareCsv(db: SQLiteDatabase) {
  const rows = await getTransactions(db);
  const lines = ['Date,Type,Amount (INR),Category,Account,Note'];
  for (const t of rows) {
    lines.push(
      [t.date, t.type, (t.amount / 100).toFixed(2), t.category_name, t.account_name, t.note ?? '']
        .map((v) => csvCell(String(v)))
        .join(','),
    );
  }
  await shareTextFile(`money-manager-${toISODate()}.csv`, lines.join('\n'), 'text/csv', 'Export transactions');
}

async function backupJson(db: SQLiteDatabase): Promise<string> {
  const tables: Record<string, unknown[]> = {};
  for (const t of INSERT_ORDER) {
    tables[t] = await db.getAllAsync(`SELECT ${columnsOf(t).join(', ')} FROM ${t}`);
  }
  return JSON.stringify({ app: 'money-manager', version: 1, exportedAt: new Date().toISOString(), tables });
}

/** Plain, readable JSON. Anyone who gets the file can read it. */
export async function shareBackup(db: SQLiteDatabase) {
  await shareTextFile(`money-manager-backup-${toISODate()}.json`, await backupJson(db), 'application/json', 'Save backup');
}

/** The same backup, locked with a passphrase. Without the passphrase it cannot be opened, by anyone, including us. */
export async function shareEncryptedBackup(db: SQLiteDatabase, passphrase: string) {
  const sealed = await encryptText(await backupJson(db), passphrase, getRandomBytes);
  await shareTextFile(`money-manager-backup-${toISODate()}.encrypted.json`, sealed, 'application/json', 'Save encrypted backup');
}

/** Reads a backup file's text. Returns the plain JSON, asking `askPassphrase` first if the file is encrypted. */
export async function openBackupText(text: string, passphrase?: string): Promise<string> {
  return isEncryptedBackup(text) ? decryptText(text, passphrase ?? '') : text;
}

/** Replaces ALL data with the backup's contents, atomically (any bad row rolls everything back). */
export async function restoreBackup(db: SQLiteDatabase, text: string): Promise<number> {
  let data: { app?: unknown; version?: unknown; tables?: Record<string, unknown> };
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('That file is not valid JSON.');
  }
  if (data?.app !== 'money-manager' || data.version !== 1 || typeof data.tables !== 'object' || !data.tables) {
    throw new Error('This is not a Money Manager backup file.');
  }
  const tables = data.tables;
  for (const t of REQUIRED_TABLES) {
    if (!Array.isArray(tables[t])) throw new Error(`Backup is missing the "${t}" table.`);
  }

  await db.withTransactionAsync(async () => {
    for (const t of [...INSERT_ORDER].reverse()) await db.runAsync(`DELETE FROM ${t}`);
    for (const t of INSERT_ORDER) {
      for (const row of (Array.isArray(tables[t]) ? tables[t] : []) as unknown[]) {
        if (typeof row !== 'object' || row === null) throw new Error(`Bad row in "${t}".`);
        const record = row as Record<string, unknown>;
        const cols = columnsOf(t).filter((c) => c in record);
        const values = cols.map((c) => {
          const v = record[c];
          if (v !== null && typeof v !== 'string' && typeof v !== 'number') throw new Error(`Bad value in ${t}.${c}.`);
          return v;
        });
        await db.runAsync(
          `INSERT INTO ${t} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
          values,
        );
      }
    }

    // Sync bookkeeping. Wiping the tables above recorded a "deleted" marker for every old row.
    //  - Old backups have no sync ids: make the built-in accounts/categories use the shared fixed ids
    //    (otherwise a second device would end up with two "Food" categories).
    //  - Rows that came back from the backup must not be reported as deleted to the cloud.
    //  - Stamp them as just edited so the next sync uploads the restored data.
    await db.execAsync(`
      UPDATE accounts SET uuid = 'default-acc-' || lower(name)
        WHERE name IN ('UPI','Cash','Bank','Card') AND uuid NOT LIKE 'default-acc-%';
      UPDATE categories SET uuid = 'default-cat-' || lower(replace(name, ' ', '-'))
        WHERE is_default = 1 AND uuid NOT LIKE 'default-cat-%';
    `);
    const now = new Date().toISOString();
    for (const t of INSERT_ORDER) {
      await db.runAsync(`DELETE FROM sync_tombstones WHERE table_name = ? AND uuid IN (SELECT uuid FROM ${t})`, t);
      await db.runAsync(`UPDATE ${t} SET updated_at = ?`, now);
    }
  });
  return (tables.transactions as unknown[]).length;
}
