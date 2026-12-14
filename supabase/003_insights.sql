-- Phase 3, part 3: a small daily limit for the optional "AI summary" feature.
-- Run this once in the Supabase SQL Editor (it is safe to run again).
--
-- The Edge Function calls claim_insight_call() *as the signed-in user* before it spends any money on Claude,
-- so the limit is counted per account and needs no secret key in the function.
-- To change the limit, edit v_limit below and run this file again.

create table if not exists public.insight_usage (
  user_id uuid    not null references auth.users (id) on delete cascade,
  day     date    not null,
  calls   integer not null default 0,
  primary key (user_id, day)
);

alter table public.insight_usage enable row level security;
-- No policies on purpose: nobody can read or write this table directly; only the function below can.
revoke all on public.insight_usage from public, anon, authenticated;

create or replace function public.claim_insight_call()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user  uuid := auth.uid();
  v_day   date := (now() at time zone 'utc')::date;
  v_limit constant integer := 10; -- summaries per account per (UTC) day
  v_calls integer;
begin
  if v_user is null then
    return false;
  end if;

  -- Housekeeping: the table never grows past about a month per user.
  delete from public.insight_usage where user_id = v_user and day < v_day - 30;

  -- One atomic statement: add a call only while under the limit. When the limit is reached the
  -- conflict branch updates nothing and returns no row, so v_calls stays null.
  insert into public.insight_usage as u (user_id, day, calls)
  values (v_user, v_day, 1)
  on conflict (user_id, day) do update set calls = u.calls + 1
  where u.calls < v_limit
  returning u.calls into v_calls;

  return v_calls is not null;
end;
$$;

revoke all on function public.claim_insight_call() from public, anon;
grant execute on function public.claim_insight_call() to authenticated;
