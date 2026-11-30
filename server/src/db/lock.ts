import type { Db } from "./open.ts";

// Named locks kept in SQLite (table `operation_lock`), shared by every process
// that opens the database file. A lock carries an expiry: a command that died
// without releasing it stops blocking once the time is up. Times are ISO
// strings, which compare in time order.

export const BOOK_MIGRATION_LOCK = "book-migration";
export const DEFAULT_LOCK_TTL_MS = 30 * 60_000;

/** True when `name` is held and not expired. */
export function isLockHeld(db: Db, name: string, at: Date): boolean {
  return (
    db
      .prepare("select 1 from operation_lock where name = ? and expires_at > ?")
      .get(name, at.toISOString()) !== undefined
  );
}

/** Take the lock; false when someone else holds it (an expired lock is taken over). */
export function tryAcquireLock(
  db: Db,
  name: string,
  at: Date,
  ttlMs: number = DEFAULT_LOCK_TTL_MS,
): boolean {
  return db.transaction(() => {
    if (isLockHeld(db, name, at)) return false;
    db.prepare(
      `insert into operation_lock (name, held_at, expires_at) values (?, ?, ?)
       on conflict(name) do update set held_at = excluded.held_at, expires_at = excluded.expires_at`,
    ).run(name, at.toISOString(), new Date(at.getTime() + ttlMs).toISOString());
    return true;
  })();
}

export function releaseLock(db: Db, name: string): void {
  db.prepare("delete from operation_lock where name = ?").run(name);
}
