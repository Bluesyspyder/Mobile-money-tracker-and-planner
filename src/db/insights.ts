// Reads the handful of aggregates src/lib/insights.ts needs. Takes a minimal `Db` so tests can run it on node:sqlite.
import type { Db } from '../lib/sync/local.ts';
import { buildInsights, type CategoryMonth, type HistoryTx, type Insight, type InsightInput, type MonthTotal } from '../lib/insights.ts';
import { shiftMonth } from '../lib/money.ts';

export async function loadInsightInput(db: Db, today: string): Promise<InsightInput> {
  const month = today.slice(0, 7);
  const fourBack = `${shiftMonth(month, -4)}-01`;
  const threeBack = `${shiftMonth(month, -3)}-01`;

  const [spent, budget, categoryMonths, monthTotals, history, recurring] = await Promise.all([
    db.getFirstAsync<{ total: number }>(
      "SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE type = 'expense' AND substr(date, 1, 7) = ?",
      month,
    ),
    db.getFirstAsync<{ amount: number }>('SELECT amount FROM budgets WHERE category_id IS NULL'),
    db.getAllAsync<CategoryMonth>(
      `SELECT c.id AS category_id, c.name, c.icon, substr(t.date, 1, 7) AS month, SUM(t.amount) AS total
         FROM transactions t JOIN categories c ON c.id = t.category_id
        WHERE t.type = 'expense' AND t.date >= ?
        GROUP BY c.id, month`,
      threeBack,
    ),
    db.getAllAsync<MonthTotal>(
      "SELECT substr(date, 1, 7) AS month, SUM(amount) AS total FROM transactions WHERE type = 'expense' AND date >= ? GROUP BY month",
      fourBack,
    ),
    // Rows that a recurring rule created are expected charges, not discoveries, so they stay out of this list.
    db.getAllAsync<HistoryTx>(
      `SELECT t.id, t.amount, t.category_id, c.name AS category_name, t.date, t.note
         FROM transactions t JOIN categories c ON c.id = t.category_id
        WHERE t.type = 'expense' AND t.recurring_id IS NULL AND t.date >= ?
        ORDER BY t.date`,
      threeBack,
    ),
    db.getAllAsync<{ note: string }>("SELECT note FROM recurring WHERE note IS NOT NULL AND type = 'expense'"),
  ]);

  return {
    today,
    budget: budget?.amount ?? null,
    spentThisMonth: spent?.total ?? 0,
    categoryMonths,
    monthTotals,
    history,
    recurringNotes: recurring.map((r) => r.note),
  };
}

export async function getInsights(db: Db, today: string): Promise<Insight[]> {
  return buildInsights(await loadInsightInput(db, today));
}
