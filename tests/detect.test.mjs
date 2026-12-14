import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';

import { DEFAULT_ACCOUNTS, DEFAULT_CATEGORIES, V1_SCHEMA_SQL, migrationV2Sql, migrationV3Sql, migrationV4Sql } from '../src/db/migrations.ts';
import { pickAccount, pickCategory, sourceLabel } from '../src/lib/detect/match.ts';
import {
  KEEP_MS,
  countPendingDetected,
  dismissAllDetected,
  getPendingDetected,
  ingestQueued,
  pruneDetected,
  resolveDetected,
} from '../src/lib/detect/store.ts';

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
  raw.exec(migrationV4Sql());
  const db = {
    getFirstAsync: async (sql, ...p) => raw.prepare(sql).get(...p) ?? null,
    getAllAsync: async (sql, ...p) => raw.prepare(sql).all(...p),
    runAsync: async (sql, ...p) => raw.prepare(sql).run(...p),
  };
  return { raw, db };
}

const T0 = 1_800_000_000_000;
const gpay = (over = {}) => ({
  package: 'com.google.android.apps.nbu.paisa.user',
  title: 'Google Pay',
  text: 'You paid ₹249.00 to Swiggy',
  postTime: T0,
  ...over,
});

test('v4 adds detected_payments and syncs nothing', () => {
  const { raw } = freshDb();
  const cols = raw.prepare('PRAGMA table_info(detected_payments)').all().map((c) => c.name);
  assert.ok(cols.includes('fingerprint') && cols.includes('raw_text'));
  // Local-only: no uuid/updated_at columns, no sync triggers.
  assert.ok(!cols.includes('uuid') && !cols.includes('updated_at'));
  const triggers = raw.prepare("SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name='detected_payments'").all();
  assert.equal(triggers.length, 0);
});

test('a parsed payment becomes one pending row', async () => {
  const { db } = freshDb();
  assert.equal(await ingestQueued(db, [gpay()]), 1);
  const [row] = await getPendingDetected(db);
  assert.equal(row.amount, 24900);
  assert.equal(row.type, 'expense');
  assert.equal(row.merchant, 'Swiggy');
  assert.equal(row.suggested_category, 'Food');
  assert.equal(row.status, 'pending');
});

test('unparseable notifications are dropped', async () => {
  const { db } = freshDb();
  const n = await ingestQueued(db, [gpay({ text: 'Your OTP is 123456' }), gpay({ text: 'Welcome to Google Pay' })]);
  assert.equal(n, 0);
  assert.equal(await countPendingDetected(db), 0);
});

test('the same notification delivered twice is stored once', async () => {
  const { db } = freshDb();
  assert.equal(await ingestQueued(db, [gpay(), gpay()]), 1);
  assert.equal(await ingestQueued(db, [gpay()]), 0);
});

test('app notification then bank SMS for one payment is stored once', async () => {
  const { db } = freshDb();
  const sms = {
    package: 'com.google.android.apps.messaging',
    title: 'HDFCBK',
    text: 'Rs.249.00 debited from a/c XX1234 to VPA swiggy@icici (UPI Ref 1)',
    postTime: T0 + 90_000, // 90 s later
  };
  assert.equal(await ingestQueued(db, [gpay(), sms]), 1);
});

test('same amount much later is a different payment', async () => {
  const { db } = freshDb();
  await ingestQueued(db, [gpay()]);
  assert.equal(await ingestQueued(db, [gpay({ postTime: T0 + 3 * 60 * 60 * 1000 })]), 1);
});

test('same amount but opposite direction is not a duplicate', async () => {
  const { db } = freshDb();
  await ingestQueued(db, [gpay()]);
  const refund = gpay({ text: 'Received ₹249.00 from Swiggy', postTime: T0 + 60_000 });
  assert.equal(await ingestQueued(db, [refund]), 1);
});

test('a dismissed payment is not offered again when the SMS arrives', async () => {
  const { db } = freshDb();
  await ingestQueued(db, [gpay()]);
  const [row] = await getPendingDetected(db);
  await resolveDetected(db, row.id, 'dismissed');
  const sms = { package: 'com.android.mms', title: 'AXISBK', text: 'INR 249.00 debited. Info: UPI/swiggy', postTime: T0 + 30_000 };
  assert.equal(await ingestQueued(db, [sms]), 0);
});

test('resolving wipes the raw text and removes it from pending', async () => {
  const { db, raw } = freshDb();
  await ingestQueued(db, [gpay()]);
  const [row] = await getPendingDetected(db);
  assert.ok(row.raw_text.includes('Swiggy'));
  await resolveDetected(db, row.id, 'accepted');
  assert.equal(await countPendingDetected(db), 0);
  const after = raw.prepare('SELECT status, raw_text FROM detected_payments WHERE id = ?').get(row.id);
  assert.equal(after.status, 'accepted');
  assert.equal(after.raw_text, null);
});

test('dismiss all clears every pending row', async () => {
  const { db } = freshDb();
  await ingestQueued(db, [gpay(), gpay({ text: 'You paid ₹10 to Chai Point', postTime: T0 + 3_600_000 })]);
  assert.equal(await countPendingDetected(db), 2);
  await dismissAllDetected(db);
  assert.equal(await countPendingDetected(db), 0);
});

test('prune drops only rows older than the retention window', async () => {
  const { db, raw } = freshDb();
  await ingestQueued(db, [gpay(), gpay({ text: 'You paid ₹10 to Chai Point', postTime: T0 + KEEP_MS })]);
  await pruneDetected(db, T0 + KEEP_MS + 1000);
  const left = raw.prepare('SELECT amount FROM detected_payments').all();
  assert.deepEqual(left.map((r) => r.amount), [1000]);
});

test('suggested names resolve to real rows, with safe fallbacks', () => {
  const cats = [{ name: 'Food' }, { name: 'Other' }, { name: 'Rent' }];
  assert.equal(pickCategory(cats, 'expense', 'food').name, 'Food'); // case-insensitive
  assert.equal(pickCategory(cats, 'expense', 'Subscriptions').name, 'Other'); // renamed/archived -> Other
  assert.equal(pickCategory(cats, 'expense', null).name, 'Other');
  assert.equal(pickCategory([{ name: 'Rent' }], 'expense', 'Food').name, 'Rent'); // no Other either -> first
  assert.equal(pickCategory([], 'expense', 'Food'), undefined);
  const accts = [{ name: 'Cash' }, { name: 'UPI' }];
  assert.equal(pickAccount(accts, 'UPI').name, 'UPI');
  assert.equal(pickAccount(accts, null).name, 'Cash');
  assert.equal(sourceLabel('com.phonepe.app'), 'PhonePe');
  assert.equal(sourceLabel('com.android.mms'), 'SMS');
});

test('upgrading a v3 database to v4 keeps existing data', () => {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON;');
  raw.exec(V1_SCHEMA_SQL);
  raw.prepare('INSERT INTO accounts (name, type, icon, color) VALUES (?,?,?,?)').run('Cash', 'cash', 'x', '#fff');
  raw.exec(migrationV2Sql());
  raw.exec(migrationV3Sql());
  raw.exec(migrationV4Sql());
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM accounts').get().n, 1);
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM detected_payments').get().n, 0);
});
