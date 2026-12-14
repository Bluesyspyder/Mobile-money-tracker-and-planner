-- Money Manager cloud sync schema, part 1.
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run. Safe to re-run.
-- THEN run 002_phase3.sql (shared households and the newer tables): the app needs both.
--
-- Design:
--  * One row per synced record, keyed by (user_id, id). `id` is the app's uuid (text, because the
--    built-in categories/accounts use fixed ids like 'default-cat-food').
--  * Row Level Security: a signed-in user can only ever read or write rows where user_id = their own id.
--  * Data columns are nullable so a delete can be stored as a tiny "tombstone" (deleted = true).
--  * `updated_at` is the client's edit time (used for last-write-wins);
--    `server_updated_at` is stamped by the server and is what devices use as their pull cursor.

create or replace function public.touch_server_updated_at()
returns trigger language plpgsql as $$
begin
  new.server_updated_at = now();
  return new;
end;
$$;

create table if not exists public.accounts (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  name text, type text, initial_balance bigint, icon text, color text, archived integer,
  updated_at timestamptz not null,
  deleted boolean not null default false,
  server_updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.categories (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  name text, type text, icon text, color text, is_default integer, archived integer,
  updated_at timestamptz not null,
  deleted boolean not null default false,
  server_updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.recurring (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  amount bigint, type text, category_id text, account_id text, note text,
  frequency text, anchor_day integer, next_run_date text,
  updated_at timestamptz not null,
  deleted boolean not null default false,
  server_updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.budgets (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  category_id text, amount bigint,
  updated_at timestamptz not null,
  deleted boolean not null default false,
  server_updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.goals (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  name text, target_amount bigint, saved_amount bigint, deadline text,
  updated_at timestamptz not null,
  deleted boolean not null default false,
  server_updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.transactions (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  amount bigint, type text, category_id text, account_id text, recurring_id text,
  date text, note text, source text, created_at text,
  updated_at timestamptz not null,
  deleted boolean not null default false,
  server_updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

do $$
declare t text;
begin
  foreach t in array array['accounts', 'categories', 'recurring', 'budgets', 'goals', 'transactions']
  loop
    execute format('alter table public.%I enable row level security', t);

    execute format('drop policy if exists "own rows" on public.%I', t);
    execute format(
      'create policy "own rows" on public.%I for all to authenticated
         using (user_id = auth.uid()) with check (user_id = auth.uid())', t);

    execute format('drop trigger if exists touch_server_updated_at on public.%I', t);
    execute format(
      'create trigger touch_server_updated_at before insert or update on public.%I
         for each row execute function public.touch_server_updated_at()', t);

    execute format(
      'create index if not exists %I on public.%I (user_id, server_updated_at)',
      t || '_pull_idx', t);
  end loop;
end $$;
