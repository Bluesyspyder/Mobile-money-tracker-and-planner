export type ConflictInput = {
  /** ISO time this phone last edited the row, or null if the phone doesn't have the row. */
  localUpdatedAt: string | null;
  /** ISO time this phone deleted the row (delete not yet pushed), or null. */
  localDeletedAt: string | null;
  /** ISO time of the edit (or delete) that is on the server. */
  remoteUpdatedAt: string;
  /** True if the server's version is a delete rather than an edit. */
  remoteDeleted: boolean;
};

/**
 * Decides whether a row arriving from the server should overwrite what is on this phone.
 * Called once per pulled row. Return true to apply the server's version, false to keep ours
 * (our version then gets pushed to the server on this same sync).
 *
 * All timestamps are ISO-8601 UTC strings of identical shape, so plain string comparison orders them.
 */
export function shouldApplyRemote(c: ConflictInput): boolean {
  // TODO(human): decide the conflict rules. Cases to settle:
  //   1. The phone doesn't have the row            -> apply (unless we deleted it: see 3)
  //   2. Both sides edited                         -> newest edit wins? what about an exact tie?
  //   3. We deleted it locally, server has an edit -> does the delete or the edit win?
  //   4. Server says deleted, we edited it later   -> does our newer edit survive?
  // Placeholder below = plain "newest edit wins", ignoring deletes. It runs, but cases 3 and 4 are not handled.
  return c.localUpdatedAt === null || c.remoteUpdatedAt > c.localUpdatedAt;
}
