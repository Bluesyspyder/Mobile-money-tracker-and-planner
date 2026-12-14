// Which cloud space this phone syncs with. Plain TypeScript with relative `.ts` imports, so tests/ can run it under Node.
import { getState, setState, type Db } from './local.ts';

/** The space this phone is syncing with. Until a household is joined it is the signed-in user's personal space (whose id is their user id). */
export async function getActiveSpaceId(db: Db, userId: string): Promise<string> {
  return (await getState(db, 'space_id')) ?? userId;
}

/**
 * Points this phone at another space. Download progress is forgotten (so the new space is read in full) and the
 * upload cursor is reset (so everything on this phone is offered to the new space). Net effect: this phone's data
 * and the space's data are merged, which is why the screens ask for confirmation before calling it.
 * Pending deletes are kept: they only mark rows the new space may never have heard of.
 */
export async function switchSpaceLocal(db: Db, spaceId: string): Promise<void> {
  await db.runAsync("DELETE FROM sync_state WHERE key LIKE 'pull\\_%' ESCAPE '\\' OR key = 'last_push'");
  await setState(db, 'space_id', spaceId);
}

/** What someone types: "ab12-cd34 ef56" -> "AB12CD34EF56". */
export const normalizeInviteCode = (input: string): string => input.replace(/[^a-z0-9]/gi, '').toUpperCase();

/** "AB12CD34EF56" -> "AB12-CD34-EF56", easier to read out loud or type. */
export const formatInviteCode = (code: string): string => normalizeInviteCode(code).replace(/(.{4})(?=.)/g, '$1-');
