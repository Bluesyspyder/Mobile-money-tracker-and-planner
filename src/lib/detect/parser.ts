// Plain TypeScript with no imports so tests/ can run it under Node.

export type ParsedPayment = {
  /** Paise. */
  amount: number;
  type: 'expense' | 'income';
  merchant: string | null;
  /** Name of one of the built-in categories, if the merchant looks familiar. */
  suggestedCategory: string | null;
  /** UPI-app notifications are UPI; bank SMS could be anything, so the app falls back to the default. */
  suggestedAccount: 'UPI' | null;
};

const AMOUNT = /(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)/i;

// Things that look like payments but are not a completed movement of money.
const IGNORE = [
  /\botp\b/i,
  /one[- ]time password/i,
  /\b(failed|declined|unsuccessful|reversed|pending)\b/i,
  /\b(requested|requesting|request(?:s)? (?:you|₹|rs))\b/i,
  /\b(reminder|due on|bill is due|overdue)\b/i,
  /\b(offer|win|earn up to|get up to|apply now|pre-?approved)\b/i,
  /\bavailable (?:bal|balance)\b.*\bonly\b/i,
];

const DEBIT_WORDS = /\b(debited|paid|pay(?:ment)? of|sent|spent|purchase|withdrawn|you paid)\b/i;
const CREDIT_WORDS = /\b(credited|received|deposited|refund(?:ed)?|cashback)\b/i;

const CATEGORY_HINTS: [RegExp, string][] = [
  [/swiggy|zomato|dominos|domino's|mcdonald|kfc|pizza|burger|cafe|restaurant|starbucks|chai|biryani/i, 'Food'],
  [/bigbasket|blinkit|zepto|dmart|d-mart|grofers|instamart|jiomart|grocer|supermarket|vegetable|kirana/i, 'Groceries'],
  [/uber|ola\b|rapido|redbus|irctc|metro|fastag|petrol|fuel|indian ?oil|bharat ?petroleum|hpcl|bpcl/i, 'Transport'],
  [/amazon|flipkart|myntra|ajio|meesho|nykaa|decathlon|lifestyle|reliance ?(?:retail|digital)/i, 'Shopping'],
  [/airtel|jio|vodafone|\bvi\b|bsnl|electricity|bescom|tneb|water ?bill|gas|broadband|recharge|dth|tata ?(?:play|sky)/i, 'Bills'],
  [/netflix|spotify|hotstar|prime ?video|youtube|apple\.com|google ?(?:play|one)|jiosaavn|zee5|sonyliv/i, 'Subscriptions'],
  [/pharmacy|apollo|medplus|1mg|netmeds|pharmeasy|hospital|clinic|diagnostic|lab\b/i, 'Health'],
  [/bookmyshow|pvr|inox|cinema|movie/i, 'Entertainment'],
  [/udemy|coursera|byju|unacademy|school|college|tuition|exam/i, 'Education'],
];

/** "SWIGGY  LIMITED" -> "Swiggy Limited" */
function tidy(raw: string): string {
  const cleaned = raw
    .replace(/@[a-z0-9.\-]+/i, '') // UPI handle: swiggy@icici -> swiggy
    .replace(/[^\p{L}\p{N}&'.\- ]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned
    .toLowerCase()
    .replace(/\b\p{L}/gu, (c) => c.toUpperCase())
    .slice(0, 40);
}

function findMerchant(text: string, type: 'expense' | 'income'): string | null {
  // "to Swiggy", "at AMAZON", "towards ..." for money going out; "from Rahul" for money coming in.
  const lead = type === 'expense' ? '(?:to|at|towards|for)' : '(?:from|by)';
  const stop = '(?=\\s+(?:on|via|using|from|ref|upi|utr|txn|\\.|,|-|@|a\\/c|ac|using|at|for|if)\\b|[.,;(\\n]|$)';
  const m = text.match(new RegExp(`\\b${lead}\\s+(?:vpa\\s+)?([^.,;(\\n]{2,60}?)${stop}`, 'i'));
  if (!m) return null;
  const name = tidy(m[1]);
  // Reject things that are account references rather than names.
  if (!name || /^(?:a\/?c|account|card|your|my|xx|x{2,})/i.test(name) || /^\d+$/.test(name)) return null;
  return name || null;
}

export function parsePayment(title: string, body: string): ParsedPayment | null {
  const text = `${title} ${body}`.replace(/\s+/g, ' ').trim();
  if (IGNORE.some((re) => re.test(text))) return null;

  const amountMatch = text.match(AMOUNT);
  if (!amountMatch) return null;
  const rupees = parseFloat(amountMatch[1].replace(/,/g, ''));
  const amount = Math.round(rupees * 100);
  if (!Number.isFinite(amount) || amount <= 0) return null;

  const debit = DEBIT_WORDS.exec(text);
  const credit = CREDIT_WORDS.exec(text);
  if (!debit && !credit) return null;
  // Bank SMS can contain both ("debited ... credited to payee"); the first one is about *this* account.
  const type: 'expense' | 'income' = debit && (!credit || debit.index <= credit.index) ? 'expense' : 'income';

  const merchant = findMerchant(text, type);
  const hint = CATEGORY_HINTS.find(([re]) => re.test(text) || (merchant ? re.test(merchant) : false));
  return {
    amount,
    type,
    merchant,
    suggestedCategory: type === 'expense' ? (hint?.[1] ?? null) : null,
    suggestedAccount: /\bupi\b|google pay|gpay|phonepe|paytm|bhim/i.test(text) ? 'UPI' : null,
  };
}
