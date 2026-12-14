import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';

import {
  DEFAULT_ACCOUNTS, DEFAULT_CATEGORIES, V1_SCHEMA_SQL, migrationV2Sql, migrationV3Sql, migrationV4Sql, migrationV5Sql,
} from '../src/db/migrations.ts';
import {
  contentTypeFor, extensionOf, markReceiptDownloaded, markReceiptUploaded, receiptObjectPath, receiptsInCloud, receiptsToUpload,
} from '../src/lib/sync/receipts-local.ts';

function phone() {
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
  raw.exec(migrationV5Sql());
  const db = {
    getFirstAsync: async (sql, ...p) => raw.prepare(sql).get(...p) ?? null,
    getAllAsync: async (sql, ...p) => raw.prepare(sql).all(...p).map((r) => ({ ...r })),
    runAsync: async (sql, ...p) => raw.prepare(sql).run(...p),
  };
  return { raw, db };
}

const OLD = '2026-01-01T00:00:00.000Z';
function addTx(raw, over = {}) {
  raw.prepare("INSERT INTO transactions (amount, type, category_id, account_id, date, note, receipt_uri, receipt_path) VALUES (?, 'expense', 1, 1, '2026-12-01', ?, ?, ?)")
    .run(1000, over.note ?? 'x', over.receipt_uri ?? null, over.receipt_path ?? null);
  const row = raw.prepare('SELECT id, uuid FROM transactions ORDER BY id DESC LIMIT 1').get();
  raw.prepare('UPDATE transactions SET updated_at = ? WHERE id = ?').run(OLD, row.id); // pretend it was synced long ago
  return { ...row };
}
const stamp = (raw, id) => raw.prepare('SELECT updated_at FROM transactions WHERE id = ?').get(id).updated_at;

test('v5: changing only the local photo location is not an edit', () => {
  const { raw } = phone();
  const { id } = addTx(raw, { receipt_uri: 'file:///a.jpg' });
  raw.prepare("UPDATE transactions SET receipt_uri = 'file:///b.jpg' WHERE id = ?").run(id);
  assert.equal(stamp(raw, id), OLD);
  raw.prepare('UPDATE transactions SET receipt_uri = NULL WHERE id = ?').run(id);
  assert.equal(stamp(raw, id), OLD);
});

test('v5: real edits, including the cloud path, still mark the row as edited', () => {
  const { raw } = phone();
  for (const [col, val] of [['note', "'changed'"], ['amount', '2222'], ['receipt_path', "'sp/tx.jpg'"], ['date', "'2026-12-02'"]]) {
    const { id } = addTx(raw);
    raw.prepare(`UPDATE transactions SET ${col} = ${val} WHERE id = ?`).run(id);
    assert.notEqual(stamp(raw, id), OLD, `${col} should bump updated_at`);
  }
  // A local photo change together with a real edit counts as an edit.
  const { id } = addTx(raw, { receipt_uri: 'file:///a.jpg' });
  raw.prepare("UPDATE transactions SET receipt_uri = 'file:///b.jpg', note = 'new' WHERE id = ?").run(id);
  assert.notEqual(stamp(raw, id), OLD);
});

test('v5: an explicit updated_at (sync applying a remote row) is still respected', () => {
  const { raw } = phone();
  const { id } = addTx(raw);
  raw.prepare("UPDATE transactions SET note = 'remote', updated_at = '2026-06-06T00:00:00.000Z' WHERE id = ?").run(id);
  assert.equal(stamp(raw, id), '2026-06-06T00:00:00.000Z');
});

test('v5 upgrades a v4 database without touching data', () => {
  const raw = new DatabaseSync(':memory:');
  raw.exec(V1_SCHEMA_SQL);
  raw.prepare('INSERT INTO accounts (name, type, icon, color) VALUES (?,?,?,?)').run('Cash', 'cash', 'x', '#fff');
  raw.prepare("INSERT INTO categories (name, type, icon, color) VALUES ('Food','expense','x','#fff')").run();
  raw.exec(migrationV2Sql());
  raw.exec(migrationV3Sql());
  raw.exec(migrationV4Sql());
  raw.prepare("INSERT INTO transactions (amount, type, category_id, account_id, date) VALUES (500,'expense',1,1,'2026-12-01')").run();
  raw.exec(migrationV5Sql());
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM transactions').get().n, 1);
});

test('uploads: photos with no cloud copy, or a copy in another space', async () => {
  const { raw, db } = phone();
  const fresh = addTx(raw, { receipt_uri: 'file:///fresh.jpg' });
  const inplace = addTx(raw, { receipt_uri: 'file:///inplace.jpg', receipt_path: 'space-A/tx1.jpg' });
  const moved = addTx(raw, { receipt_uri: 'file:///moved.jpg', receipt_path: 'space-B/tx2.jpg' });
  addTx(raw); // no photo at all
  addTx(raw, { receipt_path: 'space-A/tx3.jpg' }); // photo only in the cloud: nothing to upload

  const inA = await receiptsToUpload(db, 'space-A');
  assert.deepEqual(inA.map((r) => r.id).sort(), [fresh.id, moved.id].sort());
  const inB = await receiptsToUpload(db, 'space-B');
  // In space B: the fresh photo, and the one filed under space A (B's members cannot read it). `moved` is already there.
  assert.deepEqual(inB.map((r) => r.id).sort(), [fresh.id, inplace.id].sort());
});

test('marking uploaded makes the row sync; marking downloaded does not', async () => {
  const { raw, db } = phone();
  const up = addTx(raw, { receipt_uri: 'file:///a.jpg' });
  await markReceiptUploaded(db, up.id, `sp/${up.uuid}.jpg`);
  assert.notEqual(stamp(raw, up.id), OLD);
  assert.equal((await receiptsToUpload(db, 'sp')).length, 0);

  const down = addTx(raw, { receipt_path: 'sp/remote.jpg' });
  assert.deepEqual((await receiptsInCloud(db)).filter((r) => r.id === down.id).map((r) => r.receipt_uri), [null]);
  await markReceiptDownloaded(db, down.id, 'file:///downloaded.jpg');
  assert.equal(stamp(raw, down.id), OLD);
  assert.equal(raw.prepare('SELECT receipt_uri FROM transactions WHERE id = ?').get(down.id).receipt_uri, 'file:///downloaded.jpg');
});

test('storage paths and file types', () => {
  assert.equal(receiptObjectPath('sp', 'tx-1', '.png'), 'sp/tx-1.png');
  assert.equal(receiptObjectPath('sp', '../../other/evil', '.jpg'), 'sp/______other_evil.jpg'); // cannot climb out of the space folder
  assert.equal(receiptObjectPath('sp', 'rec-ab12-2026-12-01', '.jpg'), 'sp/rec-ab12-2026-12-01.jpg'); // real ids are untouched
  assert.equal(extensionOf('file:///data/receipt-123.JPG'), '.jpg');
  assert.equal(extensionOf('file:///x/receipt.heic?token=1'), '.heic');
  assert.equal(extensionOf('file:///x/receipt'), '.jpg');
  assert.equal(extensionOf('file:///x/evil.exe'), '.jpg'); // unexpected types never reach the storage path
  assert.equal(extensionOf('file:///x/a.b/c'), '.jpg');
  assert.equal(contentTypeFor('.png'), 'image/png');
  assert.equal(contentTypeFor('.jpg'), 'image/jpeg');
});
