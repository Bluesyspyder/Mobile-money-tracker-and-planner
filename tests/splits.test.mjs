import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';

import { DEFAULT_ACCOUNTS, DEFAULT_CATEGORIES, V1_SCHEMA_SQL, migrationV2Sql, migrationV3Sql } from '../src/db/migrations.ts';
import {
  addPerson,
  addSettlement,
  addSharedExpense,
  archivePerson,
  deleteSharedExpense,
  getBalance,
  getBalances,
  getLedger,
  getPeople,
  getRecentShared,
} from '../src/db/splits.ts';
import { describeBalance, splitEqually, unassigned } from '../src/lib/splits.ts';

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
  const db = {
    getFirstAsync: async (sql, ...p) => raw.prepare(sql).get(...p) ?? null,
    getAllAsync: async (sql, ...p) => raw.prepare(sql).all(...p),
    runAsync: async (sql, ...p) => {
      const r = raw.prepare(sql).run(...p);
      return { changes: r.changes, lastInsertRowId: Number(r.lastInsertRowid) };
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

const fmt = (p) => `₹${p / 100}`;

test('splitEqually always adds back to the total and gives the extra paise to the first people', () => {
  assert.deepEqual(splitEqually(10000, 3), [3334, 3333, 3333]);
  assert.deepEqual(splitEqually(10000, 4), [2500, 2500, 2500, 2500]);
  assert.deepEqual(splitEqually(1, 3), [1, 0, 0]);
  assert.deepEqual(splitEqually(0, 2), [0, 0]);
  for (let total = 0; total < 500; total += 7)
    for (let n = 1; n <= 9; n++) {
      const parts = splitEqually(total, n);
      assert.equal(parts.reduce((a, b) => a + b, 0), total);
      assert.ok(Math.max(...parts) - Math.min(...parts) <= 1);
    }
  assert.throws(() => splitEqually(100, 0), RangeError);
  assert.throws(() => splitEqually(10.5, 2), RangeError);
});

test('unassigned and describeBalance', () => {
  assert.equal(unassigned(1000, [400, 300]), 300);
  assert.equal(unassigned(1000, [600, 600]), -200);
  assert.equal(describeBalance('Rahul', 50000, fmt), 'Rahul owes you ₹500');
  assert.equal(describeBalance('Priya', -20000, fmt), 'You owe Priya ₹200');
  assert.equal(describeBalance('Asha', 0, fmt), 'All settled with Asha');
});

test('I pay a dinner for four: each friend owes their share; my own share is not a debt', async () => {
  const { db } = freshDb();
  const [a, b, c] = [await addPerson(db, 'Asha'), await addPerson(db, 'Bala'), await addPerson(db, 'Chitra')];
  const [me, ...rest] = splitEqually(100000, 4);
  await addSharedExpense(db, {
    description: 'Dinner',
    amount: 100000,
    paidByPersonId: null,
    date: '2026-12-01',
    splits: [{ personId: null, share: me }, ...[a, b, c].map((id, i) => ({ personId: id, share: rest[i] }))],
  });
  const balances = await getBalances(db);
  assert.deepEqual(balances.map((x) => [x.name, x.balance]), [['Asha', 25000], ['Bala', 25000], ['Chitra', 25000]]);
});

test('a friend pays and I owe my share; paying them back settles it', async () => {
  const { db } = freshDb();
  const priya = await addPerson(db, 'Priya');
  await addSharedExpense(db, {
    description: 'Cab',
    amount: 40000,
    paidByPersonId: priya,
    date: '2026-12-02',
    splits: [{ personId: null, share: 20000 }, { personId: priya, share: 20000 }],
  });
  assert.equal((await getBalance(db, priya)).balance, -20000);
  await addSettlement(db, { personId: priya, amount: 20000, direction: 'paid', date: '2026-12-03' });
  assert.equal((await getBalance(db, priya)).balance, 0);
});

test('partial repayment and then over-repayment flip the sign', async () => {
  const { db } = freshDb();
  const rahul = await addPerson(db, 'Rahul');
  await addSharedExpense(db, {
    description: 'Tickets',
    amount: 60000,
    paidByPersonId: null,
    date: '2026-12-01',
    splits: [{ personId: null, share: 30000 }, { personId: rahul, share: 30000 }],
  });
  await addSettlement(db, { personId: rahul, amount: 10000, direction: 'received', date: '2026-12-02' });
  assert.equal((await getBalance(db, rahul)).balance, 20000);
  await addSettlement(db, { personId: rahul, amount: 25000, direction: 'received', date: '2026-12-03' });
  assert.equal((await getBalance(db, rahul)).balance, -5000); // I now owe him ₹50
});

test('the ledger deltas add up to the balance, newest first', async () => {
  const { db } = freshDb();
  const rahul = await addPerson(db, 'Rahul');
  await addSharedExpense(db, { description: 'Lunch', amount: 20000, paidByPersonId: null, date: '2026-12-01', splits: [{ personId: null, share: 10000 }, { personId: rahul, share: 10000 }] });
  await addSharedExpense(db, { description: 'Movie', amount: 30000, paidByPersonId: rahul, date: '2026-12-03', splits: [{ personId: null, share: 15000 }, { personId: rahul, share: 15000 }] });
  await addSettlement(db, { personId: rahul, amount: 2000, direction: 'received', date: '2026-12-05' });
  const ledger = await getLedger(db, rahul);
  assert.deepEqual(ledger.map((e) => e.title), ['Paid you back', 'Movie', 'Lunch']);
  assert.deepEqual(ledger.map((e) => e.delta), [-2000, -15000, 10000]);
  assert.equal(ledger.reduce((s, e) => s + e.delta, 0), (await getBalance(db, rahul)).balance);
});

test('logging my share creates a normal expense for exactly my share', async () => {
  const { db, raw } = freshDb();
  const rahul = await addPerson(db, 'Rahul');
  await addSharedExpense(db, {
    description: 'Trip fuel',
    amount: 100001,
    paidByPersonId: null,
    date: '2026-12-04',
    splits: [{ personId: null, share: 50001 }, { personId: rahul, share: 50000 }],
    myExpense: { categoryId: 1, accountId: 1 },
  });
  const tx = raw.prepare('SELECT amount, type, note, date FROM transactions').all().map((r) => ({ ...r }));
  assert.deepEqual(tx, [{ amount: 50001, type: 'expense', note: 'Split: Trip fuel', date: '2026-12-04' }]);
});

test('no "my share" expense when I am not part of the split', async () => {
  const { db, raw } = freshDb();
  const [a, b] = [await addPerson(db, 'A'), await addPerson(db, 'B')];
  await addSharedExpense(db, {
    description: 'Treat',
    amount: 20000,
    paidByPersonId: null,
    date: '2026-12-04',
    splits: [{ personId: a, share: 10000 }, { personId: b, share: 10000 }],
    myExpense: { categoryId: 1, accountId: 1 },
  });
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM transactions').get().n, 0);
  assert.deepEqual((await getBalances(db)).map((x) => x.balance), [10000, 10000]);
});

test('invalid expenses are rejected and leave nothing behind', async () => {
  const { db, raw } = freshDb();
  const a = await addPerson(db, 'A');
  const base = { description: 'X', amount: 1000, paidByPersonId: null, date: '2026-12-04' };
  await assert.rejects(addSharedExpense(db, { ...base, splits: [{ personId: null, share: 400 }, { personId: a, share: 400 }] }), /less than/);
  await assert.rejects(addSharedExpense(db, { ...base, splits: [{ personId: null, share: 700 }, { personId: a, share: 700 }] }), /more than/);
  await assert.rejects(addSharedExpense(db, { ...base, splits: [] }), /at least one/);
  await assert.rejects(addSharedExpense(db, { ...base, description: ' ', splits: [{ personId: null, share: 1000 }] }), /description/);
  await assert.rejects(addSharedExpense(db, { ...base, splits: [{ personId: a, share: 500 }, { personId: a, share: 500 }] }), /twice/);
  await assert.rejects(addSharedExpense(db, { ...base, paidByPersonId: a, splits: [{ personId: a, share: 1000 }] }), /Include yourself/);
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM shared_expenses').get().n, 0);
});

test('a failure part-way through rolls the whole expense back', async () => {
  const { db, raw } = freshDb();
  // A category id that does not exist makes the "my share" insert violate its foreign key, after the expense and splits were written.
  await assert.rejects(
    addSharedExpense(db, {
      description: 'Boom',
      amount: 1000,
      paidByPersonId: null,
      date: '2026-12-04',
      splits: [{ personId: null, share: 1000 }],
      myExpense: { categoryId: 9999, accountId: 1 },
    }),
  );
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM shared_expenses').get().n, 0);
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM shared_splits').get().n, 0);
});

test('deleting a shared expense removes its splits and the balance; people are reused by name', async () => {
  const { db, raw } = freshDb();
  const rahul = await addPerson(db, 'Rahul');
  const id = await addSharedExpense(db, { description: 'Lunch', amount: 20000, paidByPersonId: null, date: '2026-12-01', splits: [{ personId: null, share: 10000 }, { personId: rahul, share: 10000 }] });
  assert.equal((await getRecentShared(db))[0].my_share, 10000);
  await deleteSharedExpense(db, id);
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM shared_splits').get().n, 0);
  assert.equal((await getBalance(db, rahul)).balance, 0);

  await archivePerson(db, rahul);
  assert.equal((await getPeople(db)).length, 0);
  assert.equal(await addPerson(db, 'rahul'), rahul); // case-insensitive: brought back, not duplicated
  assert.equal((await getPeople(db)).length, 1);
});

test('settlements must be positive', async () => {
  const { db } = freshDb();
  const a = await addPerson(db, 'A');
  assert.throws(() => addSettlement(db, { personId: a, amount: 0, direction: 'paid', date: '2026-12-01' }), /valid amount/);
});
