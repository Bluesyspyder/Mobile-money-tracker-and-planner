// Talks to the "insights" Edge Function (supabase/functions/insights) and remembers the last answer.
import { FunctionsHttpError } from '@supabase/supabase-js';
import Storage from 'expo-sqlite/kv-store';

import { supabase } from '@/lib/supabase';

import type { SummaryRequest } from '../../supabase/functions/insights/payload.ts';
import type { StoredSummary } from './ai-summary.ts';

// Kept outside the main database, like the other preferences: restoring a backup never touches it.
const KEY = 'ai_summary_v1';

/** The saved summary, but only if it belongs to `month` (YYYY-MM). */
export function getStoredSummary(month: string): StoredSummary | null {
  try {
    const raw = Storage.getItemSync(KEY);
    const saved = raw ? (JSON.parse(raw) as Partial<StoredSummary>) : null;
    if (saved && saved.month === month && typeof saved.text === 'string' && typeof saved.at === 'string') {
      return { month: saved.month, text: saved.text, at: saved.at };
    }
  } catch {
    // unreadable: treat as none
  }
  return null;
}

async function explain(error: unknown): Promise<string> {
  if (error instanceof FunctionsHttpError) {
    const response = error.context as Response;
    if (response.status === 404) return 'The summary function is not deployed yet. See the setup steps in PLAN.md.';
    try {
      const body = (await response.json()) as { error?: unknown };
      if (typeof body.error === 'string') return body.error; // the server writes these for people to read
    } catch {
      // not JSON: fall through to the generic message
    }
  }
  return 'Could not reach the summary service. Check your connection and try again.';
}

/** Asks Claude (through your own Supabase project) for a summary, and keeps it for the rest of the month. */
export async function requestSummary(request: SummaryRequest): Promise<StoredSummary> {
  if (!supabase) throw new Error('Cloud sync is not set up, so summaries are unavailable.');
  const { data, error } = await supabase.functions.invoke<{ summary?: string }>('insights', { body: request });
  if (error) throw new Error(await explain(error));
  const text = data?.summary?.trim();
  if (!text) throw new Error('The summary came back empty. Try again.');

  const saved: StoredSummary = { month: request.today.slice(0, 7), text, at: new Date().toISOString() };
  Storage.setItemSync(KEY, JSON.stringify(saved));
  return saved;
}
