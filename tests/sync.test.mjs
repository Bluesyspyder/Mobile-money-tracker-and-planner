import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';

import { DEFAULT_ACCOUNTS, DEFAULT_CATEGORIES, V1_SCHEMA_SQL, migrationV2Sql, migrationV3Sql } from '../src/db/migrations.ts';
import { applyRemote, selectRowsToPush } from '../src/lib/sync/local.ts';
import { TABLE_SPECS } from '../src/lib/sync/tables.ts';

const spec = (name) => TABLE_SPECS.find((s) => s.name === name);

function freshDb() {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON;');
  raw.exec(V1_SCHEMA_SQL);
  for (const a of DEFAULT_ACCOUNTS)
    raw.prepare('INSERT INTO accounts (name, type, icon, color) VALUES (?,?,?,?)').run(a.name, a.type, a.icon, a.color);
  for (const c of DEFAULT_CATEGORIES)
    raw.prepare('INSERT INTO categories (name, type, icon, color, is_default) VALUES (?,?,?,?,1)').run(c.name, c.type, c.icon, c.color);
  raw.exec(migrationV2Sql());
  raw.exec(migrationV3Sql());
  // Adapter giving node:sqlite the slice of expo-sqlite's async API that sync uses.
  const db = {
    getFirstAsync: async (sql, ...p) => raw.prepare(sql).get(...p) ?? null,
    getAllAsync: async (sql, ...p) => raw.prepare(sql).all(...p),
    runAsync: async (sql, ...p) => raw.prepare(sql).run(...p),
  };
  return { raw, db };
}

const remoteTx = (over = {}) => ({
  id: 'tx-1',
  amount: 25000,
  type: 'expense',
  category_id: 'default-cat-food',
  account_id: 'default-acc-upi',
  recurring_id: null,
  date: '2026-11-10',
  note: 'Swiggy',
  source: 'manual',
  created_at: '2026-11-10 12:00:00',
  updated_at: '2026-11-10T12:00:00.000+00:00', // Postgres-style offset, as PostgREST returns it
  deleted: false,
  ...over,
});

test('a new remote row is inserted with its parents resolved from uuids', async () => {
  const { raw, db } = freshDb();
  assert.equal(await applyRemote(db, spec('transactions'), remoteTx()), true);
  const row = raw.prepare('SELECT t.*, c.name AS cat, a.name AS acc FROM transactions t JOIN categories c ON c.id=t.category_id JOIN accounts a ON a.id=t.account_id').get();
  assert.equal(row.uuid, 'tx-1');
  assert.equal(row.cat, 'Food');
  assert.equal(row.acc, 'UPI');
  assert.equal(row.amount, 25000);
  assert.equal(row.updated_at, '2026-11-10T12:00:00.000Z', 'remote time is normalised and kept, not re-stamped');
});

test('a newer remote edit updates; an older one is ignored', async () => {
  const { raw, db } = freshDb();
  await applyRemote(db, spec('transactions'), remoteTx());
  assert.equal(await applyRemote(db, spec('transactions'), remoteTx({ note: 'newer', updated_at: '2026-11-11T09:00:00.000+00:00' })), true);
  assert.equal(raw.prepare('SELECT note FROM transactions').get().note, 'newer');
  assert.equal(await applyRemote(db, spec('transactions'), remoteTx({ note: 'older', updated_at: '2026-11-09T09:00:00.000+00:00' })), false);
  assert.equal(raw.prepare('SELECT note FROM transactions').get().note, 'newer');
});

test('a row whose parent is unknown is skipped, not fatal', async () => {
  const { raw, db } = freshDb();
  assert.equal(await applyRemote(db, spec('transactions'), remoteTx({ category_id: 'nope' })), false);
  assert.equal(raw.prepare('SELECT COUNT(*) n FROM transactions').get().n, 0);
});

test('a remote delete removes the row and leaves no tombstone to echo back', async () => {
  const { raw, db } = freshDb();
  await applyRemote(db, spec('goals'), { id: 'g1', name: 'Phone', target_amount: 100, saved_amount: 0, deadline: null, updated_at: '2026-11-01T00:00:00.000+00:00', deleted: false });
  assert.equal(raw.prepare('SELECT COUNT(*) n FROM goals').get().n, 1);
  assert.equal(await applyRemote(db, spec('goals'), { id: 'g1', updated_at: '2026-11-02T00:00:00.000+00:00', deleted: true }), true);
  assert.equal(raw.prepare('SELECT COUNT(*) n FROM goals').get().n, 0);
  assert.equal(raw.prepare('SELECT COUNT(*) n FROM sync_tombstones').get().n, 0);
});

test('built-in categories and accounts are never deleted by a remote delete', async () => {
  const { raw, db } = freshDb();
  await applyRemote(db, spec('categories'), { id: 'default-cat-food', updated_at: '2099-01-01T00:00:00.000Z', deleted: true });
  assert.equal(raw.prepare("SELECT COUNT(*) n FROM categories WHERE name='Food'").get().n, 1);
});

test('push query sends foreign keys as parent uuids, only for rows edited since the cursor', async () => {
  const { raw, db } = freshDb();
  raw.prepare("INSERT INTO transactions (amount,type,category_id,account_id,date) VALUES (700,'expense',1,1,'2026-11-05')").run();
  const rows = await selectRowsToPush(db, spec('transactions'), '');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].category_id, 'default-cat-food');
  assert.equal(rows[0].account_id, 'default-acc-upi');
  assert.equal(rows[0].recurring_id, null);
  assert.ok(rows[0].id && rows[0].updated_at);
  assert.ok(!('receipt_uri' in rows[0]), 'receipt path stays on the phone');
  assert.equal((await selectRowsToPush(db, spec('transactions'), '2999-01-01T00:00:00.000Z')).length, 0);
});

test('local edits and deletes are picked up by the sync bookkeeping', async () => {
  const { raw, db } = freshDb();
  raw.prepare("INSERT INTO goals (name, target_amount) VALUES ('Trip', 500)").run();
  const { uuid } = raw.prepare('SELECT uuid FROM goals').get();
  raw.prepare('DELETE FROM goals').run();
  const tomb = await db.getFirstAsync('SELECT * FROM sync_tombstones WHERE table_name = ?', 'goals');
  assert.equal(tomb.uuid, uuid);
});
