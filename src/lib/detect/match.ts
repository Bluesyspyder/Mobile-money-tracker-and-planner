// Pure helpers (no imports) for turning a detected payment's *suggested names* into real rows.
// Names rather than ids, because the parser knows nothing about this user's database, and the user may have
// renamed or archived the built-in categories.

export function matchByName<T extends { name: string }>(items: T[], name: string | null | undefined): T | undefined {
  if (!name) return undefined;
  const wanted = name.trim().toLowerCase();
  return items.find((i) => i.name.trim().toLowerCase() === wanted);
}

/** The suggested category, else "Other"/"Other Income", else whatever comes first. */
export function pickCategory<T extends { name: string }>(
  categories: T[],
  type: 'expense' | 'income',
  suggested: string | null,
): T | undefined {
  return (
    matchByName(categories, suggested) ??
    matchByName(categories, type === 'expense' ? 'Other' : 'Other Income') ??
    categories[0]
  );
}

export function pickAccount<T extends { name: string }>(accounts: T[], suggested: string | null | undefined): T | undefined {
  return matchByName(accounts, suggested) ?? accounts[0];
}

/** "com.google.android.apps.nbu.paisa.user" -> "Google Pay" */
export function sourceLabel(pkg: string): string {
  switch (pkg) {
    case 'com.google.android.apps.nbu.paisa.user':
      return 'Google Pay';
    case 'com.phonepe.app':
      return 'PhonePe';
    case 'net.one97.paytm':
      return 'Paytm';
    case 'in.org.npci.upiapp':
      return 'BHIM';
    default:
      return 'SMS';
  }
}
