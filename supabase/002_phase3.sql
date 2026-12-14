-- Money Manager cloud schema, part 2: shared households ("spaces") and the newer tables.
-- Run AFTER schema.sql (part 1): Supabase dashboard -> SQL Editor -> New query -> paste -> Run. Safe to re-run.
--
-- What this does
--  1. Adds `spaces` and `space_members`. Every user has a personal space whose id is their user id,
--     so everything already synced keeps working. A household is an extra space people join by invite code.
--  2. Switches the six existing tables from "owned by one user" to "belongs to a space", and creates the five
--     tables added since (transfers, people, shared_expenses, shared_splits, settlements).
--  3. Row Level Security: you can read and write a space's rows only while you are a member of that space.
--  4. Small RPC functions do the things the app must not do directly (create/join/leave a household, make invites).
--
-- Nothing here is readable without signing in, and invites are single-use and expire after 48 hours.

-- ---------------------------------------------------------------------------------------------------
-- 1. Spaces and membership
-- ---------------------------------------------------------------------------------------------------

create table if not exists public.spaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.space_members (
  space_id uuid not null references public.spaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  primary key (space_id, user_id)
);
create index if not exists space_members_user_idx on public.space_members (user_id);

create table if not exists public.space_invites (
  code text primary key,
  space_id uuid not null references public.spaces (id) on delete cascade,
  created_by uuid not null references auth.users (id) on delete cascade,
  expires_at timestamptz not null,
  used_at timestamptz,
  used_by uuid references auth.users (id) on delete set null
);

alter table public.spaces enable row level security;
alter table public.space_members enable row level security;
alter table public.space_invites enable row level security;

-- Membership test used by every policy. SECURITY DEFINER so it can read space_members without
-- tripping that table's own policy (which would recurse).
create or replace function public.is_space_member(sid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.space_members m where m.space_id = sid and m.user_id = auth.uid()
  );
$$;

drop policy if exists "members read" on public.spaces;
create policy "members read" on public.spaces for select to authenticated
  using (public.is_space_member(id));

drop policy if exists "members read" on public.space_members;
create policy "members read" on public.space_members for select to authenticated
  using (public.is_space_member(space_id));
-- No insert/update/delete policies on spaces, space_members or space_invites: the app can only change
-- them through the functions below, which enforce the rules.

-- Everyone gets a personal space the moment they exist.
-- Backfill for accounts created before this file was run:
insert into public.spaces (id, name, created_by)
  select id, 'Personal', id from auth.users
  on conflict (id) do nothing;
insert into public.space_members (space_id, user_id, role)
  select id, id, 'owner' from auth.users
  on conflict do nothing;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.spaces (id, name, created_by) values (new.id, 'Personal', new.id) on conflict do nothing;
  insert into public.space_members (space_id, user_id, role) values (new.id, new.id, 'owner') on conflict do nothing;
  return new;
end;
$$;

-- For people who sign up from now on. If this project does not allow triggers on auth.users, the app
-- falls back to ensure_personal_space() below, so a failure here is not fatal.
do $$
begin
  drop trigger if exists on_auth_user_created_space on auth.users;
  create trigger on_auth_user_created_space after insert on auth.users
    for each row execute function public.handle_new_user();
exception when others then
  raise notice 'Skipped the sign-up trigger (%). The app will create personal spaces itself.', sqlerrm;
end $$;

-- ---------------------------------------------------------------------------------------------------
-- 2. Data tables belong to a space
-- ---------------------------------------------------------------------------------------------------

create or replace function public.touch_server_updated_at()
returns trigger language plpgsql as $$
begin
  new.server_updated_at = now();
  return new;
end;
$$;

-- The five tables added after part 1. Foreign keys are stored as the parent row's uuid (text).
create table if not exists public.transfers (
  space_id uuid not null, user_id uuid default auth.uid(), id text not null,
  amount bigint, date text, note text, from_account_id text, to_account_id text,
  updated_at timestamptz not null, deleted boolean not null default false,
  server_updated_at timestamptz not null default now(),
  primary key (space_id, id)
);
create table if not exists public.people (
  space_id uuid not null, user_id uuid default auth.uid(), id text not null,
  name text, archived integer,
  updated_at timestamptz not null, deleted boolean not null default false,
  server_updated_at timestamptz not null default now(),
  primary key (space_id, id)
);
create table if not exists public.shared_expenses (
  space_id uuid not null, user_id uuid default auth.uid(), id text not null,
  description text, amount bigint, date text, paid_by_person_id text,
  updated_at timestamptz not null, deleted boolean not null default false,
  server_updated_at timestamptz not null default now(),
  primary key (space_id, id)
);
create table if not exists public.shared_splits (
  space_id uuid not null, user_id uuid default auth.uid(), id text not null,
  share bigint, shared_expense_id text, person_id text,
  updated_at timestamptz not null, deleted boolean not null default false,
  server_updated_at timestamptz not null default now(),
  primary key (space_id, id)
);
create table if not exists public.settlements (
  space_id uuid not null, user_id uuid default auth.uid(), id text not null,
  amount bigint, direction text, date text, note text, person_id text,
  updated_at timestamptz not null, deleted boolean not null default false,
  server_updated_at timestamptz not null default now(),
  primary key (space_id, id)
);

-- Receipt photos live in Storage; the transaction only remembers where.
alter table public.transactions add column if not exists receipt_path text;

-- Move the six original tables from user_id to space_id, and wire up all eleven.
do $$
declare
  t text;
  pk text;
  pk_has_space boolean;
begin
  foreach t in array array['accounts', 'categories', 'recurring', 'budgets', 'goals', 'transactions']
  loop
    execute format('alter table public.%I add column if not exists space_id uuid', t);
    -- Everything synced so far was personal: its space is the user's own space.
    execute format('update public.%I set space_id = user_id where space_id is null', t);
    execute format('alter table public.%I alter column space_id set not null', t);

    -- Primary key (user_id, id) -> (space_id, id). This must come before user_id is relaxed below,
    -- because a column that is part of the primary key cannot be made nullable.
    select c.conname,
           exists (
             select 1 from unnest(c.conkey) k
             join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k
             where a.attname = 'space_id')
      into pk, pk_has_space
      from pg_constraint c
      where c.conrelid = format('public.%I', t)::regclass and c.contype = 'p';
    if pk is not null and not pk_has_space then
      execute format('alter table public.%I drop constraint %I', t, pk);
      execute format('alter table public.%I add primary key (space_id, id)', t);
    end if;

    -- user_id now only records who created a row, and must not take other people's rows with it
    -- if that person deletes their account.
    execute format('alter table public.%I alter column user_id drop not null', t);
    execute format('alter table public.%I drop constraint if exists %I', t, t || '_user_id_fkey');
    execute format(
      'alter table public.%I add constraint %I foreign key (user_id) references auth.users (id) on delete set null',
      t, t || '_user_id_fkey');
  end loop;

  foreach t in array array[
    'accounts', 'categories', 'recurring', 'budgets', 'goals', 'transactions',
    'transfers', 'people', 'shared_expenses', 'shared_splits', 'settlements']
  loop
    -- Deleting a space deletes its data.
    execute format('alter table public.%I drop constraint if exists %I', t, t || '_space_id_fkey');
    execute format(
      'alter table public.%I add constraint %I foreign key (space_id) references public.spaces (id) on delete cascade',
      t, t || '_space_id_fkey');

    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "own rows" on public.%I', t);
    execute format('drop policy if exists "space members" on public.%I', t);
    execute format(
      'create policy "space members" on public.%I for all to authenticated
         using (public.is_space_member(space_id)) with check (public.is_space_member(space_id))', t);

    execute format('drop trigger if exists touch_server_updated_at on public.%I', t);
    execute format(
      'create trigger touch_server_updated_at before insert or update on public.%I
         for each row execute function public.touch_server_updated_at()', t);

    execute format('drop index if exists public.%I', t || '_pull_idx');
    execute format(
      'create index if not exists %I on public.%I (space_id, server_updated_at)', t || '_space_pull_idx', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------------
-- 3. Functions the app calls
-- ---------------------------------------------------------------------------------------------------

-- Fallback for projects where the sign-up trigger could not be installed. Returns the personal space id.
create or replace function public.ensure_personal_space()
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Not signed in'; end if;
  insert into public.spaces (id, name, created_by) values (uid, 'Personal', uid) on conflict do nothing;
  insert into public.space_members (space_id, user_id, role) values (uid, uid, 'owner') on conflict do nothing;
  return uid;
end;
$$;

-- Spaces I belong to, personal one first.
create or replace function public.my_spaces()
returns table (id uuid, name text, is_personal boolean, role text, member_count bigint)
language sql stable security definer set search_path = public as $$
  select s.id, s.name, (s.id = s.created_by), m.role,
         (select count(*) from public.space_members x where x.space_id = s.id)
  from public.spaces s
  join public.space_members m on m.space_id = s.id and m.user_id = auth.uid()
  order by (s.id = s.created_by) desc, s.name;
$$;

create or replace function public.create_space(p_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  sid uuid;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Give the household a name'; end if;
  insert into public.spaces (name, created_by) values (trim(p_name), uid) returning id into sid;
  insert into public.space_members (space_id, user_id, role) values (sid, uid, 'owner');
  return sid;
end;
$$;

-- A single-use code, valid for 48 hours, that lets one more person join a household.
create or replace function public.create_invite(p_space uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  new_code text;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  if not public.is_space_member(p_space) then raise exception 'You are not in that household'; end if;
  if exists (select 1 from public.spaces where id = p_space and id = created_by) then
    raise exception 'Personal data cannot be shared. Create a household first.';
  end if;
  delete from public.space_invites where expires_at < now() - interval '1 day' or used_at < now() - interval '1 day';
  new_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
  insert into public.space_invites (code, space_id, created_by, expires_at)
    values (new_code, p_space, uid, now() + interval '48 hours');
  return new_code;
end;
$$;

create or replace function public.accept_invite(p_code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  inv public.space_invites%rowtype;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  select * into inv from public.space_invites
    where code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'))
    for update;
  if not found or inv.used_at is not null or inv.expires_at < now() then
    raise exception 'That invite code is not valid, or it has expired';
  end if;
  insert into public.space_members (space_id, user_id, role) values (inv.space_id, uid, 'member')
    on conflict do nothing;
  update public.space_invites set used_at = now(), used_by = uid where code = inv.code;
  return inv.space_id;
end;
$$;

-- Leaving removes you from the household. If you were the last member the household (and its cloud copy) is deleted;
-- if you were the owner, the longest-standing member takes over. Every phone keeps its own local copy.
create or replace function public.leave_space(p_space uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  was_owner boolean;
  remaining int;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  if exists (select 1 from public.spaces where id = p_space and id = created_by) then
    raise exception 'You cannot leave your personal space';
  end if;
  select (role = 'owner') into was_owner from public.space_members where space_id = p_space and user_id = uid;
  if was_owner is null then return; end if; -- not a member: nothing to do
  delete from public.space_members where space_id = p_space and user_id = uid;
  select count(*) into remaining from public.space_members where space_id = p_space;
  if remaining = 0 then
    delete from public.spaces where id = p_space;
  elsif was_owner and not exists (select 1 from public.space_members where space_id = p_space and role = 'owner') then
    update public.space_members set role = 'owner'
      where space_id = p_space
        and user_id = (select user_id from public.space_members where space_id = p_space order by joined_at, user_id limit 1);
  end if;
end;
$$;

create or replace function public.space_members_list(p_space uuid)
returns table (user_id uuid, email text, role text, joined_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_space_member(p_space) then raise exception 'You are not in that household'; end if;
  return query
    select m.user_id, u.email::text, m.role, m.joined_at
    from public.space_members m join auth.users u on u.id = m.user_id
    where m.space_id = p_space
    order by m.joined_at, m.user_id;
end;
$$;

-- Only signed-in users may call these (PostgREST would otherwise expose them to anonymous callers too).
do $$
declare f text;
begin
  foreach f in array array[
    'is_space_member(uuid)', 'ensure_personal_space()', 'my_spaces()', 'create_space(text)',
    'create_invite(uuid)', 'accept_invite(text)', 'leave_space(uuid)', 'space_members_list(uuid)']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------------
-- 4. Receipt photos (private Storage bucket)
-- ---------------------------------------------------------------------------------------------------
-- Files live at "<space id>/<transaction id>.jpg". The first folder is the space, and the rules below let
-- you read or write a file only while you are a member of that space. The bucket is private: photos are
-- only reachable through short-lived signed links the app asks for.

-- The space a storage path belongs to, or null if the first folder is not a uuid (so it matches nothing).
create or replace function public.space_of_object(object_name text)
returns uuid language plpgsql immutable as $$
begin
  return (string_to_array(object_name, '/'))[1]::uuid;
exception when others then
  return null;
end;
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('receipts', 'receipts', false, 5242880,
          array['image/jpeg', 'image/png', 'image/webp', 'image/heic'])
  on conflict (id) do update
    set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "receipts: members read" on storage.objects;
create policy "receipts: members read" on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and public.is_space_member(public.space_of_object(name)));

drop policy if exists "receipts: members add" on storage.objects;
create policy "receipts: members add" on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts' and public.is_space_member(public.space_of_object(name)));

drop policy if exists "receipts: members replace" on storage.objects;
create policy "receipts: members replace" on storage.objects for update to authenticated
  using (bucket_id = 'receipts' and public.is_space_member(public.space_of_object(name)))
  with check (bucket_id = 'receipts' and public.is_space_member(public.space_of_object(name)));

drop policy if exists "receipts: members delete" on storage.objects;
create policy "receipts: members delete" on storage.objects for delete to authenticated
  using (bucket_id = 'receipts' and public.is_space_member(public.space_of_object(name)));
