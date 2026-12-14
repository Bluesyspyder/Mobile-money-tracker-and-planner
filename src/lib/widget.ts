import type { SQLiteDatabase } from 'expo-sqlite';

import { getBudgetStatus, getMonthSummary, getTodaySpend } from '@/db/queries';
import { formatMoney, monthKey, toISODate } from '@/lib/money';
import SpendWidget from '@/widgets/SpendWidget';

/**
 * Pushes fresh numbers to the home-screen widget. Safe to call anywhere: if widgets aren't
 * available (no development build, widget not placed on the home screen) it quietly does nothing.
 */
export async function refreshWidget(db: SQLiteDatabase): Promise<void> {
  try {
    const month = monthKey();
    const [today, summary, budgets] = await Promise.all([
      getTodaySpend(db, toISODate()),
      getMonthSummary(db, month),
      getBudgetStatus(db, month),
    ]);
    const overall = budgets.find((b) => b.category_id === null);
    const monthName = new Date().toLocaleDateString('en-IN', { month: 'long' });

    SpendWidget.updateSnapshot({
      today: formatMoney(today),
      monthLine: `${formatMoney(summary.expense)} spent in ${monthName}`,
      hasBudget: Boolean(overall),
      budgetRatio: overall ? Math.min(1, overall.spent / overall.amount) : 0,
      overBudget: overall ? overall.spent > overall.amount : false,
      budgetLine: overall
        ? overall.spent > overall.amount
          ? `Over budget by ${formatMoney(overall.spent - overall.amount)}`
          : `${formatMoney(overall.amount - overall.spent)} left of ${formatMoney(overall.amount)}`
        : '',
    });
  } catch {
    // Widgets are a nicety; never let them break the app.
  }
}
