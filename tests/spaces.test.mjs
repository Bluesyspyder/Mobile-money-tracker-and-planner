import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';

import { DEFAULT_ACCOUNTS, DEFAULT_CATEGORIES, V1_SCHEMA_SQL, migrationV2Sql, migrationV3Sql } from '../src/db/migrations.ts';
import { processDueRecurring, recurringTxUuid } from '../src/lib/recurring.ts';
import { applyRemote, getState, selectRowsToPush, setState } from '../src/lib/sync/local.ts';
import { formatInviteCode, getActiveSpaceId, normalizeInviteCode, switchSpaceLocal } from '../src/lib/sync/spaces-local.ts';
import { TABLE_SPECS, specsFor } from '../src/lib/sync/tables.ts';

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
  const db = {
    getFirstAsync: async (sql, ...p) => raw.prepare(sql).get(...p) ?? null,
    getAllAsync: async (sql, ...p) => raw.prepare(sql).all(...p).map((r) => ({ ...r })),
    runAsync: async (sql, ...p) => {
      const r = raw.prepare(sql).run(...p);
      return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
    },
    withTransactionAsync: async (fn) => {
      raw.exec('BEGIN');
      try {
        await fn();
        raw.exec('COMMIT');
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      }
    },
  };
  return { raw, db };
}

const spec = (name) => TABLE_SPECS.find((s) => s.name === name);

/** What one phone would upload for a table, as another phone would receive it. */
const upload = async (db, table) => (await selectRowsToPush(db, spec(table), '')).map((r) => ({ ...r, deleted: false }));
const download = async (db, table, rows) => {
  for (const r of rows) await applyRemote(db, spec(table), r);
};

test('invite codes: typed any way, shown in groups of four', () => {
  assert.equal(normalizeInviteCode(' ab12-cd34 ef56 '), 'AB12CD34EF56');
  assert.equal(formatInviteCode('ab12cd34ef56'), 'AB12-CD34-EF56');
  assert.equal(formatInviteCode(formatInviteCode('ab12cd34ef56')), 'AB12-CD34-EF56'); // idempotent
});

test('a household syncs everything except the personal-only bill-splitting tables', () => {
  const personal = specsFor(true).map((s) => s.name);
  const household = specsFor(false).map((s) => s.name);
  assert.equal(personal.length, 11);
  assert.deepEqual(
    personal.filter((n) => !household.includes(n)).sort(),
    ['people', 'settlements', 'shared_expenses', 'shared_splits'],
  );
  // Parents still come before children after filtering, so a pulled child can find its parent.
  for (const list of [personal, household])
    for (const s of specsFor(list === personal))
      for (const ref of s.refs) assert.ok(list.indexOf(ref.table) < list.indexOf(s.name), `${ref.table} before ${s.name}`);
});

test('the active space defaults to personal until a household is chosen', async () => {
  const { db } = phone();
  assert.equal(await getActiveSpaceId(db, 'user-1'), 'user-1');
  await switchSpaceLocal(db, 'house-9');
  assert.equal(await getActiveSpaceId(db, 'user-1'), 'house-9');
});

test('switching spaces forgets download progress and upload cursor, but keeps the rest', async () => {
  const { db } = phone();
  await setState(db, 'user_id', 'user-1');
  await setState(db, 'personal_ready', 'user-1');
  await setState(db, 'last_sync', '2026-12-01T00:00:00.000Z');
  await setState(db, 'last_push', '2026-12-01T00:00:00.000Z');
  await setState(db, 'pull_accounts', '2026-12-01T00:00:00.000Z');
  await setState(db, 'pull_transactions', '2026-12-01T00:00:00.000Z');
  await switchSpaceLocal(db, 'house-9');
  assert.equal(await getState(db, 'last_push'), null);
  assert.equal(await getState(db, 'pull_accounts'), null);
  assert.equal(await getState(db, 'pull_transactions'), null);
  assert.equal(await getState(db, 'user_id'), 'user-1');
  assert.equal(await getState(db, 'personal_ready'), 'user-1');
  assert.equal(await getState(db, 'last_sync'), '2026-12-01T00:00:00.000Z');
  assert.equal(await getState(db, 'space_id'), 'house-9');
});

test('after switching, everything on the phone is offered to the new space (since = "")', async () => {
  const { db, raw } = phone();
  raw.prepare("INSERT INTO goals (name, target_amount) VALUES ('Trip', 5000)").run();
  await setState(db, 'last_push', '2999-01-01T00:00:00.000Z'); // pretend nothing is "new" any more
  assert.equal((await selectRowsToPush(db, spec('goals'), (await getState(db, 'last_push')) ?? '')).length, 0);
  await switchSpaceLocal(db, 'house-9');
  assert.equal((await selectRowsToPush(db, spec('goals'), (await getState(db, 'last_push')) ?? '')).length, 1);
});

// ---- Recurring entries across two phones ----

function addRent(raw) {
  raw.prepare(
    `INSERT INTO recurring (amount, type, category_id, account_id, note, frequency, anchor_day, next_run_date)
     VALUES (1500000, 'expense', (SELECT id FROM categories WHERE name = 'Rent'), 1, 'Rent', 'monthly', 1, '2026-10-01')`,
  ).run();
}

test('a rule creates one transaction per due date with a predictable id', async () => {
  const { db, raw } = phone();
  addRent(raw);
  const { uuid } = raw.prepare('SELECT uuid FROM recurring').get();
  assert.equal(await processDueRecurring(db, '2026-12-05'), 3);
  const rows = raw.prepare("SELECT uuid, date, updated_at FROM transactions WHERE source = 'recurring' ORDER BY date").all();
  assert.deepEqual(rows.map((r) => r.uuid), ['2026-10-01', '2026-11-01', '2026-12-01'].map((d) => recurringTxUuid(uuid, d)));
  assert.ok(rows.every((r) => r.updated_at), 'updated_at must be set or the row would never be uploaded');
  assert.equal(raw.prepare('SELECT next_run_date FROM recurring').get().next_run_date, '2027-01-01');
  assert.equal(await processDueRecurring(db, '2026-12-05'), 0); // nothing more is due
});

test('two phones that both process the same rule end up with one copy of each transaction', async () => {
  const one = phone();
  const two = phone();
  addRent(one.raw);
  await download(two.db, 'recurring', await upload(one.db, 'recurring')); // phone two receives the rule

  // Both phones are opened on the same day before either has synced.
  assert.equal(await processDueRecurring(one.db, '2026-12-05'), 3);
  assert.equal(await processDueRecurring(two.db, '2026-12-05'), 3);

  // They now exchange transactions both ways, as a sync would.
  const fromOne = await upload(one.db, 'transactions');
  const fromTwo = await upload(two.db, 'transactions');
  await download(two.db, 'transactions', fromOne);
  await download(one.db, 'transactions', fromTwo);

  for (const p of [one, two]) {
    assert.equal(p.raw.prepare("SELECT COUNT(*) AS n FROM transactions WHERE source = 'recurring'").get().n, 3);
    assert.equal(p.raw.prepare('SELECT COUNT(DISTINCT uuid) AS n FROM transactions').get().n, 3);
  }
  // And on the "server" too: both phones sent the same three ids.
  assert.deepEqual(fromOne.map((r) => r.id).sort(), fromTwo.map((r) => r.id).sort());
});

test('a phone that already received the transactions skips them without error', async () => {
  const one = phone();
  const two = phone();
  addRent(one.raw);
  await download(two.db, 'recurring', await upload(one.db, 'recurring'));
  await processDueRecurring(one.db, '2026-12-05');
  await download(two.db, 'transactions', await upload(one.db, 'transactions')); // transactions arrive, rule update has not
  assert.equal(await processDueRecurring(two.db, '2026-12-05'), 0); // all three already there: ignored, not duplicated, not thrown
  assert.equal(two.raw.prepare("SELECT COUNT(*) AS n FROM transactions WHERE source = 'recurring'").get().n, 3);
  assert.equal(two.raw.prepare('SELECT next_run_date FROM recurring').get().next_run_date, '2027-01-01'); // still caught up
});
