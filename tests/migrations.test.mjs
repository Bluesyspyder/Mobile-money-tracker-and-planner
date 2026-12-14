import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';

import {
  DEFAULT_ACCOUNTS,
  DEFAULT_CATEGORIES,
  SYNC_TABLES,
  V1_SCHEMA_SQL,
  migrationV2Sql,
  migrationV3Sql,
} from '../src/db/migrations.ts';

function seeded() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(V1_SCHEMA_SQL);
  for (const a of DEFAULT_ACCOUNTS)
    db.prepare('INSERT INTO accounts (name, type, icon, color) VALUES (?,?,?,?)').run(a.name, a.type, a.icon, a.color);
  for (const c of DEFAULT_CATEGORIES)
    db.prepare('INSERT INTO categories (name, type, icon, color, is_default) VALUES (?,?,?,?,1)').run(c.name, c.type, c.icon, c.color);
  return db;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test('v2 backfills existing v1 data and gives defaults fixed ids', () => {
  const db = seeded();
  db.prepare("INSERT INTO transactions (amount,type,category_id,account_id,date) VALUES (500,'expense',1,1,'2026-11-01')").run();
  db.prepare('INSERT INTO budgets (category_id, amount) VALUES (NULL, 100000)').run();
  db.prepare('INSERT INTO budgets (category_id, amount) VALUES (1, 5000)').run();
  db.exec(migrationV2Sql());
  db.exec(migrationV3Sql());

  for (const t of SYNC_TABLES) {
    const rows = db.prepare(`SELECT uuid, updated_at FROM ${t}`).all();
    assert.ok(rows.every((r) => r.uuid && r.updated_at), `${t}: every row has uuid + updated_at`);
    assert.equal(new Set(rows.map((r) => r.uuid)).size, rows.length, `${t}: uuids unique`);
  }
  assert.equal(db.prepare("SELECT uuid FROM categories WHERE name='Food'").get().uuid, 'default-cat-food');
  assert.equal(db.prepare("SELECT uuid FROM categories WHERE name='Other Income'").get().uuid, 'default-cat-other-income');
  assert.equal(db.prepare("SELECT uuid FROM accounts WHERE name='UPI'").get().uuid, 'default-acc-upi');
  assert.equal(db.prepare('SELECT uuid FROM budgets WHERE category_id IS NULL').get().uuid, 'budget-overall');
  assert.equal(db.prepare('SELECT uuid FROM budgets WHERE category_id = 1').get().uuid, 'budget-default-cat-food');
  assert.match(db.prepare('SELECT uuid FROM transactions').get().uuid, UUID_RE);
});

test('new rows get uuid + updated_at from triggers', () => {
  const db = seeded();
  db.exec(migrationV2Sql());
  db.exec(migrationV3Sql());
  db.prepare("INSERT INTO transactions (amount,type,category_id,account_id,date) VALUES (900,'expense',2,1,'2026-11-02')").run();
  const row = db.prepare('SELECT uuid, updated_at FROM transactions').get();
  assert.match(row.uuid, UUID_RE);
  assert.match(row.updated_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);

  db.prepare('INSERT INTO budgets (category_id, amount) VALUES (NULL, 1)').run();
  assert.equal(db.prepare('SELECT uuid FROM budgets').get().uuid, 'budget-overall');
});

test('local UPDATE bumps updated_at, but an explicit updated_at is kept (sync apply)', async () => {
  const db = seeded();
  db.exec(migrationV2Sql());
  db.exec(migrationV3Sql());
  db.prepare("INSERT INTO goals (name, target_amount) VALUES ('Phone', 100)").run();
  const before = db.prepare('SELECT updated_at FROM goals').get().updated_at;
  await sleep(10);
  db.prepare('UPDATE goals SET saved_amount = 50').run();
  const bumped = db.prepare('SELECT updated_at FROM goals').get().updated_at;
  assert.ok(bumped > before, 'local edit bumps updated_at');

  db.prepare("UPDATE goals SET saved_amount = 60, updated_at = '2030-01-01T00:00:00.000Z'").run();
  assert.equal(db.prepare('SELECT updated_at FROM goals').get().updated_at, '2030-01-01T00:00:00.000Z');
});

test('deleting a row records a tombstone with its uuid', () => {
  const db = seeded();
  db.exec(migrationV2Sql());
  db.exec(migrationV3Sql());
  db.prepare("INSERT INTO goals (name, target_amount) VALUES ('Trip', 100)").run();
  const { uuid } = db.prepare('SELECT uuid FROM goals').get();
  db.prepare('DELETE FROM goals').run();
  const t = db.prepare('SELECT * FROM sync_tombstones').all();
  assert.equal(t.length, 1);
  assert.equal(t[0].table_name, 'goals');
  assert.equal(t[0].uuid, uuid);
});

test('v3: transfers reject same-account moves; new tables get uuids', () => {
  const db = seeded();
  db.exec(migrationV2Sql());
  db.exec(migrationV3Sql());
  assert.throws(() => db.prepare("INSERT INTO transfers (amount, from_account_id, to_account_id, date) VALUES (100, 1, 1, '2026-11-01')").run());
  db.prepare("INSERT INTO transfers (amount, from_account_id, to_account_id, date) VALUES (100, 1, 2, '2026-11-01')").run();
  assert.match(db.prepare('SELECT uuid FROM transfers').get().uuid, UUID_RE);
  db.prepare("INSERT INTO people (name) VALUES ('Asha')").run();
  assert.match(db.prepare('SELECT uuid FROM people').get().uuid, UUID_RE);
});

test('v3: deleting a shared expense cascades to its splits and tombstones both', () => {
  const db = seeded();
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(migrationV2Sql());
  db.exec(migrationV3Sql());
  db.prepare("INSERT INTO people (name) VALUES ('Asha')").run();
  db.prepare("INSERT INTO shared_expenses (description, amount, date) VALUES ('Dinner', 1000, '2026-11-02')").run();
  db.prepare('INSERT INTO shared_splits (shared_expense_id, person_id, share) VALUES (1, NULL, 500)').run();
  db.prepare('INSERT INTO shared_splits (shared_expense_id, person_id, share) VALUES (1, 1, 500)').run();
  db.prepare('DELETE FROM shared_expenses WHERE id = 1').run();
  assert.equal(db.prepare('SELECT COUNT(*) n FROM shared_splits').get().n, 0);
  const tombs = db.prepare('SELECT table_name, COUNT(*) n FROM sync_tombstones GROUP BY table_name').all();
  assert.deepEqual(
    tombs.map((t) => [t.table_name, t.n]).sort(),
    [['shared_expenses', 1], ['shared_splits', 2]],
  );
});

test('v3 upgrades an existing v2 database without touching its data', () => {
  const db = seeded();
  db.exec(migrationV2Sql());
  db.prepare("INSERT INTO transactions (amount,type,category_id,account_id,date) VALUES (500,'expense',1,1,'2026-11-01')").run();
  db.exec(migrationV3Sql());
  const row = db.prepare('SELECT amount, receipt_path FROM transactions').get();
  assert.equal(row.amount, 500);
  assert.equal(row.receipt_path, null);
});
