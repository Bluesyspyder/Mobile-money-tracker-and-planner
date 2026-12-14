// What the optional "AI summary" sends to the cloud. Kept separate and pure so a test can pin down exactly what leaves the phone.
import type { SummaryRequest } from '../../supabase/functions/insights/payload.ts';
import type { InsightInput } from './insights.ts';

/**
 * Totals only. Every field is copied by name on purpose: if InsightInput later grows (it already carries individual
 * expenses with their notes for subscription detection), nothing new can slip into the request by accident.
 */
export function buildSummaryRequest(input: InsightInput): SummaryRequest {
  return {
    today: input.today,
    budget: input.budget,
    spentThisMonth: input.spentThisMonth,
    categories: input.categoryMonths.map((c) => ({ name: c.name, month: c.month, total: c.total })),
    months: input.monthTotals.map((m) => ({ month: m.month, total: m.total })),
  };
}

/** The summary is kept per calendar month, so opening the screen again does not spend another call. */
export type StoredSummary = { month: string; text: string; at: string };
