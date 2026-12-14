import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';

import { DEFAULT_ACCOUNTS, DEFAULT_CATEGORIES, V1_SCHEMA_SQL, migrationV2Sql, migrationV3Sql } from '../src/db/migrations.ts';
import { getInsights } from '../src/db/insights.ts';
import { buildInsights, daysInMonth, median, normalizeNote, projectMonthEnd } from '../src/lib/insights.ts';

const input = (over = {}) => ({
  today: '2026-12-15',
  budget: null,
  spentThisMonth: 0,
  categoryMonths: [],
  monthTotals: [],
  history: [],
  recurringNotes: [],
  ...over,
});
const byId = (list, id) => list.find((i) => i.id === id);

test('helpers', () => {
  assert.equal(daysInMonth('2026-02'), 28);
  assert.equal(daysInMonth('2028-02'), 29);
  assert.equal(daysInMonth('2026-12'), 31);
  assert.equal(projectMonthEnd(50000, 10, 30), 150000);
  assert.equal(projectMonthEnd(123, 0, 30), 123);
  assert.equal(median([5, 1, 3]), 3);
  assert.equal(median([1, 2, 3, 4]), 3); // rounds the midpoint 2.5 up
  assert.equal(median([]), 0);
  assert.equal(normalizeNote('Netflix 649 #2'), 'netflix');
  assert.equal(normalizeNote('  SPOTIFY  '), 'spotify');
  assert.equal(normalizeNote(null), '');
});

test('pace: too early in the month says nothing', () => {
  assert.equal(byId(buildInsights(input({ today: '2026-12-02', spentThisMonth: 90000 })), 'pace'), undefined);
});

test('pace: without a budget it just projects', () => {
  const p = byId(buildInsights(input({ today: '2026-12-10', spentThisMonth: 100000 })), 'pace');
  assert.equal(p.tone, 'info');
  assert.match(p.title, /₹3,100\b/); // ₹1,000 in 10 days -> ₹3,100 over a 31-day month
});

test('pace: over budget warns, on track is good, exhausted warns', () => {
  const over = byId(buildInsights(input({ today: '2026-12-10', spentThisMonth: 100000, budget: 200000 })), 'pace');
  assert.equal(over.tone, 'warn');
  assert.match(over.title, /over budget/);
  const fine = byId(buildInsights(input({ today: '2026-12-10', spentThisMonth: 40000, budget: 200000 })), 'pace');
  assert.equal(fine.tone, 'good');
  const gone = byId(buildInsights(input({ today: '2026-12-10', spentThisMonth: 250000, budget: 200000 })), 'pace');
  assert.equal(gone.tone, 'warn');
  assert.match(gone.title, /whole budget/);
});

const cm = (month, total, id = 1, name = 'Food') => ({ category_id: id, name, icon: '🍔', month, total });

test('category spike needs history, a 1.5x jump and a real rupee difference', () => {
  const usual = [cm('2026-09', 300000), cm('2026-10', 300000), cm('2026-11', 300000)];
  const spike = buildInsights(input({ today: '2026-12-15', categoryMonths: [...usual, cm('2026-12', 300000)] }));
  assert.ok(byId(spike, 'spike-1')); // 300000 in 15 days -> ~620000 vs 300000 usual
  const normal = buildInsights(input({ today: '2026-12-15', categoryMonths: [...usual, cm('2026-12', 150000)] }));
  assert.equal(byId(normal, 'spike-1'), undefined);
  const tooEarly = buildInsights(input({ today: '2026-12-05', categoryMonths: [...usual, cm('2026-12', 300000)] }));
  assert.equal(byId(tooEarly, 'spike-1'), undefined);
  const newCategory = buildInsights(input({ today: '2026-12-15', categoryMonths: [cm('2026-12', 300000)] }));
  assert.equal(byId(newCategory, 'spike-1'), undefined);
  const tiny = buildInsights(input({ today: '2026-12-15', categoryMonths: [cm('2026-09', 40000), cm('2026-10', 40000), cm('2026-11', 40000), cm('2026-12', 40000)] }));
  assert.equal(byId(tiny, 'spike-1'), undefined);
});

test('category drop is only reported late in the month', () => {
  const usual = [cm('2026-09', 600000), cm('2026-10', 600000), cm('2026-11', 600000)];
  assert.ok(byId(buildInsights(input({ today: '2026-12-25', categoryMonths: [...usual, cm('2026-12', 100000)] })), 'drop-1'));
  assert.equal(byId(buildInsights(input({ today: '2026-12-12', categoryMonths: [...usual, cm('2026-12', 100000)] })), 'drop-1'), undefined);
});

const tx = (id, date, amount, note = null, cat = 1, name = 'Shopping') => ({ id, amount, category_id: cat, category_name: name, date, note });

test('a monthly charge is suggested as recurring, once, unless already a rule', () => {
  const history = [tx(1, '2026-09-05', 64900, 'Netflix'), tx(2, '2026-10-05', 64900, 'Netflix'), tx(3, '2026-11-05', 64900, 'Netflix 649')];
  const found = byId(buildInsights(input({ history })), 'sub-netflix');
  assert.ok(found);
  assert.equal(found.addRecurring.amount, '64900');
  assert.equal(found.addRecurring.recurring, '1');
  assert.equal(byId(buildInsights(input({ history, recurringNotes: ['netflix'] })), 'sub-netflix'), undefined);
});

test('irregular or varying charges are not subscriptions', () => {
  const irregular = [tx(1, '2026-09-05', 500, 'Chai'), tx(2, '2026-09-20', 500, 'Chai'), tx(3, '2026-11-20', 500, 'Chai')];
  assert.equal(byId(buildInsights(input({ history: irregular })), 'sub-chai'), undefined);
  const varying = [tx(1, '2026-09-05', 50000, 'Groceries'), tx(2, '2026-10-05', 90000, 'Groceries'), tx(3, '2026-11-05', 30000, 'Groceries')];
  assert.equal(byId(buildInsights(input({ history: varying })), 'sub-groceries'), undefined);
  const twice = [tx(1, '2026-10-05', 64900, 'Hotstar'), tx(2, '2026-11-05', 64900, 'Hotstar')];
  assert.equal(byId(buildInsights(input({ history: twice })), 'sub-hotstar'), undefined);
});

test('an unusually large purchase stands out against that category', () => {
  const past = [1, 2, 3, 4, 5, 6].map((n) => tx(n, `2026-10-${String(n + 3).padStart(2, '0')}`, 20000, 'misc'));
  const history = [...past, tx(99, '2026-12-08', 90000, 'Headphones')];
  const big = byId(buildInsights(input({ history })), 'big-99');
  assert.ok(big);
  assert.match(big.detail, /Headphones/);
  // Too few earlier purchases: no baseline, so no verdict.
  assert.equal(byId(buildInsights(input({ history: [...past.slice(0, 3), tx(99, '2026-12-08', 90000)] })), 'big-99'), undefined);
  // Large relative to usual, but small in rupees.
  const cheap = [1, 2, 3, 4, 5, 6].map((n) => tx(n, `2026-10-0${n}`, 1000));
  assert.equal(byId(buildInsights(input({ history: [...cheap, tx(98, '2026-12-08', 4000)] })), 'big-98'), undefined);
});

test('last month vs the three before it', () => {
  const totals = (last) => [
    { month: '2026-08', total: 1000000 },
    { month: '2026-09', total: 1000000 },
    { month: '2026-10', total: 1000000 },
    { month: '2026-11', total: last },
  ];
  // today is December, so "last month" is November and the baseline is Aug-Oct.
  const up = byId(buildInsights(input({ monthTotals: totals(1300000) })), 'trend');
  assert.equal(up.tone, 'info');
  assert.match(up.title, /up 30%/);
  const down = byId(buildInsights(input({ monthTotals: totals(700000) })), 'trend');
  assert.equal(down.tone, 'good');
  assert.equal(byId(buildInsights(input({ monthTotals: totals(1050000) })), 'trend'), undefined); // within 15%
  assert.equal(byId(buildInsights(input({ monthTotals: [{ month: '2026-11', total: 500000 }] })), 'trend'), undefined); // no baseline
});

test('warnings sort ahead of information and good news, and pace stays first', () => {
  const usual = [cm('2026-09', 300000), cm('2026-10', 300000), cm('2026-11', 300000)];
  const list = buildInsights(
    input({
      today: '2026-12-15',
      spentThisMonth: 100000,
      budget: 500000,
      categoryMonths: [...usual, cm('2026-12', 300000)],
      history: [tx(1, '2026-09-05', 64900, 'Netflix'), tx(2, '2026-10-05', 64900, 'Netflix'), tx(3, '2026-11-05', 64900, 'Netflix')],
    }),
  );
  assert.equal(list[0].id, 'pace');
  assert.deepEqual(list.slice(1).map((i) => i.id), ['spike-1', 'sub-netflix']);
});

test('against a real database: aggregates, recurring-created rows are ignored, budget is read', async () => {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON;');
  raw.exec(V1_SCHEMA_SQL);
  for (const a of DEFAULT_ACCOUNTS) raw.prepare('INSERT INTO accounts (name, type, icon, color) VALUES (?,?,?,?)').run(a.name, a.type, a.icon, a.color);
  for (const c of DEFAULT_CATEGORIES) raw.prepare('INSERT INTO categories (name, type, icon, color, is_default) VALUES (?,?,?,?,1)').run(c.name, c.type, c.icon, c.color);
  raw.exec(migrationV2Sql());
  raw.exec(migrationV3Sql());
  const db = {
    getFirstAsync: async (sql, ...p) => raw.prepare(sql).get(...p) ?? null,
    getAllAsync: async (sql, ...p) => raw.prepare(sql).all(...p).map((r) => ({ ...r })),
    runAsync: async (sql, ...p) => raw.prepare(sql).run(...p),
  };
  const add = raw.prepare('INSERT INTO transactions (amount, type, category_id, account_id, date, note, recurring_id) VALUES (?, ?, 1, 1, ?, ?, ?)');
  raw.prepare('INSERT INTO budgets (category_id, amount) VALUES (NULL, 500000)').run();
  // A monthly Netflix the user typed by hand, and a rent-like charge a recurring rule generated.
  for (const d of ['2026-09-05', '2026-10-05', '2026-11-05']) add.run(64900, 'expense', d, 'Netflix', null);
  for (const d of ['2026-09-01', '2026-10-01', '2026-11-01']) add.run(1500000, 'expense', d, 'Rent', 1);
  add.run(100000, 'expense', '2026-12-03', 'Dinner', null);
  add.run(999999, 'income', '2026-12-04', 'Salary', null); // income is never spending

  const list = await getInsights(db, '2026-12-10');
  const pace = byId(list, 'pace');
  assert.ok(pace); // 100000 spent by Dec 10, budget 500000
  assert.ok(byId(list, 'sub-netflix'));
  assert.equal(byId(list, 'sub-rent'), undefined, 'recurring-created rows are not "discoveries"');
});
