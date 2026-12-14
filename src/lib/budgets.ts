import type { BudgetStatus } from '@/db/queries';
import { formatMoney } from '@/lib/money';

/** Returns 100 if `after` newly reaches the limit, 80 if it newly reaches 80%, else null. */
export function crossedThreshold(before: number, after: number, limit: number): 80 | 100 | null {
  if (before < limit && after >= limit) return 100;
  if (before < limit * 0.8 && after >= limit * 0.8) return 80;
  return null;
}

/**
 * Compares budget status before and after saving an expense and returns a message
 * for every budget (overall, or the expense's own category) that just crossed 80% or 100%.
 */
export function collectBudgetAlerts(before: BudgetStatus[], after: BudgetStatus[], categoryId: number): string[] {
  const messages: string[] = [];
  for (const a of after) {
    if (a.category_id !== null && a.category_id !== categoryId) continue;
    const b = before.find((x) => x.id === a.id);
    if (!b) continue;
    const level = crossedThreshold(b.spent, a.spent, a.amount);
    if (!level) continue;
    const label = a.category_id === null ? 'Monthly budget' : `${a.icon ?? ''} ${a.name} budget`.trim();
    messages.push(
      level === 100
        ? `${label}: over the limit (${formatMoney(a.spent)} of ${formatMoney(a.amount)})`
        : `${label}: 80% used (${formatMoney(a.spent)} of ${formatMoney(a.amount)})`,
    );
  }
  return messages;
}
