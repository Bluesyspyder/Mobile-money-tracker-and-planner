// Calls to the household functions defined in supabase/002_phase3.sql. Thin on purpose: every rule
// (who may invite, single-use codes, who may leave) is enforced on the server, not here.
import type { SQLiteDatabase } from 'expo-sqlite';

import { supabase } from '@/lib/supabase';

import { getActiveSpaceId, normalizeInviteCode, switchSpaceLocal } from './spaces-local.ts';

export type SpaceInfo = { id: string; name: string; is_personal: boolean; role: 'owner' | 'member'; member_count: number };
export type Member = { user_id: string; email: string; role: 'owner' | 'member'; joined_at: string };

function client() {
  if (!supabase) throw new Error('Cloud sync is not set up yet.');
  return supabase;
}

async function userId(): Promise<string> {
  const { data } = await client().auth.getSession();
  if (!data.session) throw new Error('Sign in first.');
  return data.session.user.id;
}

async function call<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await client().rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export const listSpaces = async () => (await call<SpaceInfo[]>('my_spaces')).map((s) => ({ ...s, member_count: Number(s.member_count) }));
export const listMembers = (spaceId: string) => call<Member[]>('space_members_list', { p_space: spaceId });
export const createInvite = (spaceId: string) => call<string>('create_invite', { p_space: spaceId });

export async function getActiveSpace(db: SQLiteDatabase): Promise<string> {
  return getActiveSpaceId(db, await userId());
}

/** Creates a household and moves this phone onto it, merging this phone's data in. */
export async function createHousehold(db: SQLiteDatabase, name: string): Promise<string> {
  const id = await call<string>('create_space', { p_name: name });
  await switchSpaceLocal(db, id);
  return id;
}

/** Joins with an invite code and moves this phone onto the household, merging this phone's data in. */
export async function joinHousehold(db: SQLiteDatabase, code: string): Promise<string> {
  const id = await call<string>('accept_invite', { p_code: normalizeInviteCode(code) });
  await switchSpaceLocal(db, id);
  return id;
}

/** Leaves the household. This phone keeps its copy and goes back to syncing with your personal space. */
export async function leaveHousehold(db: SQLiteDatabase, spaceId: string): Promise<void> {
  await call<null>('leave_space', { p_space: spaceId });
  await switchSpaceLocal(db, await userId());
}
