// Pure split arithmetic (no imports) so it can run under Node in tests/. All amounts are integer paise.

/**
 * Divides `total` among `count` people so the parts add up to `total` exactly.
 * When it does not divide evenly the first people each take one extra paisa, so callers list themselves
 * first: whoever fronted the rounding is you, not your friends. (₹100 / 3 -> 33.34, 33.33, 33.33.)
 */
export function splitEqually(total: number, count: number): number[] {
  if (!Number.isInteger(total) || total < 0) throw new RangeError('total must be a whole number of paise');
  if (!Number.isInteger(count) || count < 1) throw new RangeError('count must be at least 1');
  const base = Math.floor(total / count);
  const extra = total - base * count;
  return Array.from({ length: count }, (_, i) => base + (i < extra ? 1 : 0));
}

/** What is still unassigned after custom shares are entered. Negative means the shares exceed the total. */
export function unassigned(total: number, shares: number[]): number {
  return total - shares.reduce((a, b) => a + b, 0);
}

/** "Rahul owes you ₹500" / "You owe Priya ₹200" / "All settled with Asha". `fmt` formats paise as money. */
export function describeBalance(name: string, balance: number, fmt: (paise: number) => string): string {
  if (balance > 0) return `${name} owes you ${fmt(balance)}`;
  if (balance < 0) return `You owe ${name} ${fmt(-balance)}`;
  return `All settled with ${name}`;
}
