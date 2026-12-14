import type { SQLiteDatabase } from 'expo-sqlite';

import {
  DATABASE_VERSION,
  DEFAULT_ACCOUNTS,
  DEFAULT_CATEGORIES,
  V1_SCHEMA_SQL,
  migrationV2Sql,
  migrationV3Sql,
  migrationV4Sql,
  migrationV5Sql,
} from '@/db/migrations';

export const DATABASE_NAME = 'money.db';

/**
 * Runs when the app opens (via <SQLiteProvider onInit>).
 * Uses PRAGMA user_version so each migration is applied exactly once, in order.
 * All money amounts are stored as INTEGER paise (₹1 = 100) to avoid float errors.
 */
export async function migrateDbIfNeeded(db: SQLiteDatabase) {
  await db.execAsync(`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;`);

  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  let version = row?.user_version ?? 0;
  if (version >= DATABASE_VERSION) return;

  if (version === 0) {
    await db.withTransactionAsync(async () => {
      await db.execAsync(V1_SCHEMA_SQL);
      for (const a of DEFAULT_ACCOUNTS) {
        await db.runAsync(
          'INSERT INTO accounts (name, type, icon, color) VALUES (?, ?, ?, ?)',
          a.name, a.type, a.icon, a.color,
        );
      }
      for (const c of DEFAULT_CATEGORIES) {
        await db.runAsync(
          'INSERT INTO categories (name, type, icon, color, is_default) VALUES (?, ?, ?, ?, 1)',
          c.name, c.type, c.icon, c.color,
        );
      }
    });
    version = 1;
  }

  if (version === 1) {
    await db.withTransactionAsync(async () => {
      await db.execAsync(migrationV2Sql());
    });
    version = 2;
  }

  if (version === 2) {
    await db.withTransactionAsync(async () => {
      await db.execAsync(migrationV3Sql());
    });
    version = 3;
  }

  if (version === 3) {
    await db.withTransactionAsync(async () => {
      await db.execAsync(migrationV4Sql());
    });
    version = 4;
  }

  if (version === 4) {
    await db.withTransactionAsync(async () => {
      await db.execAsync(migrationV5Sql());
    });
    version = 5;
  }

  await db.execAsync(`PRAGMA user_version = ${DATABASE_VERSION}`);
}
