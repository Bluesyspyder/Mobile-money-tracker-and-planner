// On-device spending insights. Pure functions over plain data (no database, no network), so every
// number here can be unit-tested and nothing about your spending leaves the phone. Amounts are paise.
import { formatMoney, shiftMonth } from './money.ts';

export type CategoryMonth = { category_id: number; name: string; icon: string; month: string; total: number };
export type MonthTotal = { month: string; total: number };
export type HistoryTx = {
  id: number;
  amount: number;
  category_id: number;
  category_name: string;
  date: string;
  note: string | null;
};

export type InsightInput = {
  /** Local date, YYYY-MM-DD. */
  today: string;
  /** The overall monthly budget, or null if there is none. */
  budget: number | null;
  spentThisMonth: number;
  /** Expense totals per category per month: this month and at least the three before it. */
  categoryMonths: CategoryMonth[];
  /** Expense totals per month: at least the four months before this one. Months with no spending may be absent. */
  monthTotals: MonthTotal[];
  /** Individual expenses over roughly the last four months, this month included. */
  history: HistoryTx[];
  /** Notes of existing recurring rules, so known subscriptions are not suggested again. */
  recurringNotes: string[];
};

export type Insight = {
  id: string;
  tone: 'warn' | 'good' | 'info';
  title: string;
  detail: string;
  /** Pre-filled "add recurring" form for a detected subscription. */
  addRecurring?: Record<string, string>;
};

const DAY_MS = 24 * 60 * 60 * 1000;

export function daysInMonth(month: string): number {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

/** Straight-line run rate: what the month will total if the days so far are typical. */
export function projectMonthEnd(spent: number, dayOfMonth: number, totalDays: number): number {
  if (dayOfMonth <= 0) return spent;
  return Math.round((spent / dayOfMonth) * totalDays);
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

/** "Netflix 649 #2" -> "netflix": the same charge written slightly differently each month groups together. */
export function normalizeNote(note: string | null | undefined): string {
  return (note ?? '')
    .toLowerCase()
    .replace(/[\d₹.,#/\\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24);
}

const dayNumber = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
};

function paceInsight(i: InsightInput, day: number, total: number): Insight | null {
  // Three days of data say little: one big shop on day 1 would "project" to a huge month.
  if (day < 4) return null;
  const projected = projectMonthEnd(i.spentThisMonth, day, total);
  if (i.budget === null) {
    return {
      id: 'pace',
      tone: 'info',
      title: `On pace for about ${formatMoney(projected)} this month`,
      detail: `You have spent ${formatMoney(i.spentThisMonth)} in ${day} days. Set a monthly budget to see how that compares.`,
    };
  }
  const left = i.budget - i.spentThisMonth;
  if (left <= 0) {
    return {
      id: 'pace',
      tone: 'warn',
      title: 'You have used your whole budget',
      detail: `${formatMoney(i.spentThisMonth)} spent against a ${formatMoney(i.budget)} budget, with ${total - day} days still to go.`,
    };
  }
  const daysLeft = total - day + 1; // counting today
  const perDay = Math.floor(left / daysLeft);
  if (projected > i.budget) {
    return {
      id: 'pace',
      tone: 'warn',
      title: `On pace to go ${formatMoney(projected - i.budget)} over budget`,
      detail: `At this rate the month ends near ${formatMoney(projected)} against a ${formatMoney(i.budget)} budget. Keeping to about ${formatMoney(perDay)} a day from here gets you back on track.`,
    };
  }
  return {
    id: 'pace',
    tone: 'good',
    title: 'You are on track for your budget',
    detail: `Projected ${formatMoney(projected)} of ${formatMoney(i.budget)}. You can spend about ${formatMoney(perDay)} a day for the rest of the month.`,
  };
}

function categoryInsights(i: InsightInput, month: string, day: number, total: number): Insight[] {
  if (day < 7) return [];
  const prior = [1, 2, 3].map((n) => shiftMonth(month, -n));
  const byCategory = new Map<number, { name: string; icon: string; now: number; before: number }>();
  for (const r of i.categoryMonths) {
    const entry = byCategory.get(r.category_id) ?? { name: r.name, icon: r.icon, now: 0, before: 0 };
    if (r.month === month) entry.now += r.total;
    else if (prior.includes(r.month)) entry.before += r.total;
    byCategory.set(r.category_id, entry);
  }
  const out: Insight[] = [];
  for (const [id, c] of byCategory) {
    // Need real history: a category that is new this month has nothing to be compared with.
    if (c.before < 100000) continue;
    const usual = Math.round(c.before / 3);
    const projected = projectMonthEnd(c.now, day, total);
    if (projected >= usual * 1.5 && projected - usual >= 50000) {
      out.push({
        id: `spike-${id}`,
        tone: 'warn',
        title: `${c.icon} ${c.name} is running high`,
        detail: `On pace for ${formatMoney(projected)} this month, against about ${formatMoney(usual)} in a usual month.`,
      });
    } else if (day >= 20 && projected <= usual * 0.5 && usual - projected >= 100000) {
      out.push({
        id: `drop-${id}`,
        tone: 'good',
        title: `${c.icon} You are spending less on ${c.name}`,
        detail: `About ${formatMoney(projected)} this month against ${formatMoney(usual)} in a usual month.`,
      });
    }
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

function bigPurchases(i: InsightInput, month: string): Insight[] {
  const out: Insight[] = [];
  const mine = i.history.filter((t) => t.date.startsWith(month)).sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  for (const t of mine) {
    const others = i.history.filter((o) => o.category_id === t.category_id && o.id !== t.id && !o.date.startsWith(month));
    if (others.length < 5) continue;
    const usual = median(others.map((o) => o.amount));
    if (usual > 0 && t.amount >= usual * 3 && t.amount >= 50000) {
      out.push({
        id: `big-${t.id}`,
        tone: 'info',
        title: `Unusually large: ${formatMoney(t.amount)} on ${t.category_name}`,
        detail: `${t.note?.trim() || 'This purchase'} on ${t.date} is about ${Math.round(t.amount / usual)}× your typical ${t.category_name} expense (${formatMoney(usual)}).`,
      });
    }
    if (out.length === 2) break;
  }
  return out;
}

/** Charges that repeat about monthly at about the same amount, that no recurring rule covers yet. */
function subscriptions(i: InsightInput): Insight[] {
  const known = new Set(i.recurringNotes.map(normalizeNote).filter(Boolean));
  const groups = new Map<string, HistoryTx[]>();
  for (const t of i.history) {
    const key = normalizeNote(t.note);
    if (!key || known.has(key)) continue;
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  const out: Insight[] = [];
  for (const [key, txs] of groups) {
    if (txs.length < 3) continue;
    const sorted = [...txs].sort((a, b) => a.date.localeCompare(b.date));
    const gapsOk = sorted.every((t, n) => n === 0 || (dayNumber(t.date) - dayNumber(sorted[n - 1].date) >= 24 && dayNumber(t.date) - dayNumber(sorted[n - 1].date) <= 38));
    if (!gapsOk) continue;
    const typical = median(sorted.map((t) => t.amount));
    if (!sorted.every((t) => Math.abs(t.amount - typical) <= typical * 0.1)) continue;
    const latest = sorted[sorted.length - 1];
    const label = latest.note?.trim() || key;
    out.push({
      id: `sub-${key}`,
      tone: 'info',
      title: `${label} looks like a monthly charge`,
      detail: `${formatMoney(typical)} for ${sorted.length} months in a row. Add it as a recurring entry to track it and get a reminder before it is due.`,
      addRecurring: { recurring: '1', type: 'expense', amount: String(typical), note: label, categoryName: latest.category_name },
    });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id)).slice(0, 3);
}

function lastMonthTrend(i: InsightInput, month: string): Insight | null {
  const last = shiftMonth(month, -1);
  const totals = new Map(i.monthTotals.map((m) => [m.month, m.total]));
  const lastTotal = totals.get(last) ?? 0;
  const before = [2, 3, 4].map((n) => totals.get(shiftMonth(month, -n)) ?? 0);
  const avg = before.reduce((a, b) => a + b, 0) / 3;
  // Needs a real baseline, and at least two of the three earlier months to have had any spending.
  if (before.filter((v) => v > 0).length < 2 || avg < 100000 || lastTotal === 0) return null;
  const change = Math.round(((lastTotal - avg) / avg) * 100);
  if (Math.abs(change) < 15) return null;
  return {
    id: 'trend',
    tone: change > 0 ? 'info' : 'good',
    title: change > 0 ? `Last month's spending was up ${change}%` : `Last month's spending was down ${-change}%`,
    detail: `${formatMoney(lastTotal)} against an average of ${formatMoney(Math.round(avg))} over the three months before.`,
  };
}

const RANK = { warn: 0, info: 1, good: 2 } as const;

/** Everything worth saying right now, the pace headline first, then warnings, then the rest. */
export function buildInsights(input: InsightInput): Insight[] {
  const month = input.today.slice(0, 7);
  const day = Number(input.today.slice(8, 10));
  const total = daysInMonth(month);

  const pace = paceInsight(input, day, total);
  const trend = lastMonthTrend(input, month);
  const rest = [
    ...categoryInsights(input, month, day, total),
    ...bigPurchases(input, month),
    ...subscriptions(input),
    ...(trend ? [trend] : []),
  ].sort((a, b) => RANK[a.tone] - RANK[b.tone]);
  return pace ? [pace, ...rest] : rest;
}
