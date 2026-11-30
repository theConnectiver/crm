import type { Db } from "../db/open.ts";

const WINDOW_MS = 24 * 3_600_000;

export type FailureBudget = ReturnType<typeof createFailureBudget>;

/**
 * CRM-wide cap on authentications sent to Stalwart, which bans the CRM address
 * for good after 100 failures in 24 h. Kept in SQLite so a restart does not
 * reset it. An attempt is reserved before the call and released when it did
 * not fail (success, second factor asked, Stalwart unreachable), so concurrent
 * requests cannot overshoot the cap.
 */
export function createFailureBudget(opts: {
  db: Db;
  cap: number;
  now: () => number;
}) {
  const { db, cap, now } = opts;
  const used = () =>
    (
      db
        .prepare(
          "select count(*) as n from stalwart_auth_attempts where at > ?",
        )
        .get(now() - WINDOW_MS) as { n: number }
    ).n;

  return {
    cap,
    used,
    /** An attempt id, or undefined when the cap is reached (do not call Stalwart). */
    reserve(): number | undefined {
      db.prepare("delete from stalwart_auth_attempts where at <= ?").run(
        now() - WINDOW_MS,
      );
      if (used() >= cap) return undefined;
      return Number(
        db
          .prepare("insert into stalwart_auth_attempts (at) values (?)")
          .run(now()).lastInsertRowid,
      );
    },
    /** The attempt did not fail: give its slot back. */
    release(id: number) {
      db.prepare("delete from stalwart_auth_attempts where id = ?").run(id);
    },
  };
}
