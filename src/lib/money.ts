/** Amounts are stored as integer paise. ₹1 = 100 paise. */

const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 2,
  minimumFractionDigits: 0,
});

/** 12500050 -> "₹1,25,000.5" */
export function formatMoney(paise: number): string {
  return inr.format(paise / 100);
}

/** "1,250.75" -> 125075. Returns null for invalid / non-positive input. */
export function parseMoney(input: string): number | null {
  const cleaned = input.replace(/[₹,\s]/g, '');
  if (!/^\d+(\.\d{0,2})?$/.test(cleaned)) return null;
  const paise = Math.round(parseFloat(cleaned) * 100);
  return paise > 0 ? paise : null;
}

/** Local date as 'YYYY-MM-DD' (not UTC, so late-night entries land on the right day). */
export function toISODate(d: Date = new Date()): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

/** 'YYYY-MM' prefix for the month containing d. */
export function monthKey(d: Date = new Date()): string {
  return toISODate(d).slice(0, 7);
}

export function formatDayHeading(iso: string): string {
  const today = toISODate();
  const y = new Date();
  y.setDate(y.getDate() - 1);
  if (iso === today) return 'Today';
  if (iso === toISODate(y)) return 'Yesterday';
  const [yr, mo, da] = iso.split('-').map(Number);
  return new Date(yr, mo - 1, da).toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

/** 'YYYY-MM' shifted by `delta` months. */
export function shiftMonth(key: string, delta: number): string {
  const [y, m] = key.split('-').map(Number);
  return monthKey(new Date(y, m - 1 + delta, 1));
}

/** Like parseMoney but an empty field means 0. Returns null for invalid input. */
export function parseMoneyOrZero(input: string): number | null {
  if (input.trim() === '') return 0;
  const cleaned = input.replace(/[₹,\s]/g, '');
  if (!/^\d+(\.\d{0,2})?$/.test(cleaned)) return null;
  return Math.round(parseFloat(cleaned) * 100);
}

/** True for a real calendar date written as YYYY-MM-DD. */
export function isValidISODate(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const [y, m, d] = iso.split('-').map(Number);
  return toISODate(new Date(y, m - 1, d)) === iso;
}
