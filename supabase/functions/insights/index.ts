// Supabase Edge Function "insights": turns a month of spending totals into a short written summary with Claude.
// Optional feature. The app works fully without it; nothing here runs unless you press "Summarise" in the app.
//
// One-time setup (run these yourself from the project folder; see PLAN.md for the full steps):
//   1. SQL Editor: run supabase/003_insights.sql           (adds the daily limit)
//   2. npx supabase login
//   3. npx supabase link --project-ref <your project ref>
//   4. npx supabase secrets set ANTHROPIC_API_KEY=<your Anthropic API key>
//   5. npx supabase functions deploy insights --no-verify-jwt
//
// Why --no-verify-jwt: the gateway check only understands the project's legacy JWT secret. This function does its
// own, stricter check below (it asks Supabase Auth whether the caller is a real signed-in user) before doing anything.
//
// Optional secret: INSIGHTS_MODEL, e.g. claude-haiku-5-5 for a cheaper summary. Defaults to claude-opus-5-5.
import Anthropic from 'npm:@anthropic-ai/sdk@1.17.0';
import { createClient } from 'npm:@supabase/supabase-js@2';

import { BadRequest, SYSTEM_PROMPT, buildPrompt, parseRequest } from './payload.ts';

const MODEL = Deno.env.get('INSIGHTS_MODEL') ?? 'claude-opus-5-5';
const MAX_BODY_CHARS = 32_000; // a full request is a few kilobytes; this only stops abuse
const DAILY_LIMIT_MESSAGE = 'You have used all of today’s summaries. Try again tomorrow.';

function reply(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method !== 'POST') return reply(405, { error: 'Use POST.' });

  // 1. Who is calling? Never spend anything before this succeeds.
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_ANON_KEY') ?? req.headers.get('apikey');
  const anthropicKey = Deno.env.get('ANTHROPIC_API_KEY');
  if (!url || !key) return reply(500, { error: 'The summary service is missing its Supabase settings.' });
  if (!anthropicKey) return reply(500, { error: 'The summary service has no Anthropic key yet. Set the ANTHROPIC_API_KEY secret.' });

  const supabase = createClient(url, key, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: who, error: authError } = await supabase.auth.getUser();
  if (authError || !who.user) return reply(401, { error: 'Sign in to use summaries.' });

  // 2. Is the request well-formed? Bad requests cost nothing and do not use up a daily call.
  let request;
  try {
    const raw = await req.text();
    if (raw.length > MAX_BODY_CHARS) throw new BadRequest('That request is too large.');
    request = parseRequest(JSON.parse(raw));
  } catch (e) {
    return reply(400, { error: e instanceof BadRequest ? e.message : 'Send valid JSON.' });
  }

  // 3. Daily limit, counted per account in the database (supabase/003_insights.sql).
  const { data: allowed, error: limitError } = await supabase.rpc('claim_insight_call');
  if (limitError) {
    console.error('claim_insight_call failed:', limitError.message);
    return reply(500, { error: 'Could not check your daily limit. Has supabase/003_insights.sql been run?' });
  }
  if (!allowed) return reply(429, { error: DAILY_LIMIT_MESSAGE });

  // 4. Ask Claude. Thinking is always on for this model, so effort is the control: "low" is plenty for a short summary.
  try {
    const client = new Anthropic({ apiKey: anthropicKey });
    const response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default', // if a safety filter declines, a fallback model answers instead of the call failing
      output_config: { effort: 'low' },
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: buildPrompt(request) }],
    });

    // Token counts only: no user data in the logs.
    console.log(JSON.stringify({ model: response.model, input: response.usage.input_tokens, output: response.usage.output_tokens }));

    if (response.stop_reason === 'refusal') return reply(502, { error: 'Claude could not write a summary this time.' });
    const text = response.content
      .flatMap((block) => (block.type === 'text' ? [block.text] : []))
      .join('')
      .trim();
    if (response.stop_reason === 'max_tokens' || !text) return reply(502, { error: 'The summary came back incomplete. Try again.' });

    return reply(200, { summary: text });
  } catch (e) {
    // Log the kind of failure, never the request body.
    console.error('Anthropic call failed:', e instanceof Anthropic.APIError ? `${e.status} ${e.message}` : String(e));
    if (e instanceof Anthropic.RateLimitError) return reply(503, { error: 'Claude is busy right now. Try again in a minute.' });
    if (e instanceof Anthropic.AuthenticationError) return reply(500, { error: 'The summary service’s Anthropic key was rejected.' });
    return reply(502, { error: 'Could not reach Claude. Try again shortly.' });
  }
});
