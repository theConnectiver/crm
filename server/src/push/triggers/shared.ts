// Helpers shared by the push triggers: eligible users and the push_sent ledger.

import type { Db } from "../../db/open.ts";
import type { PushPayload } from "../sender.ts";

export type PrefColumn = "invitation" | "reminder" | "overdue";
export type EligibleUser = {
  id: number;
  email: string;
  stalwartAccountId: string;
};

/**
 * Enabled users holding at least one subscription whose switch for `pref` is
 * on (no prefs row means every trigger is on, the table default).
 */
export function eligibleUsers(db: Db, pref: PrefColumn): EligibleUser[] {
  const rows = db
    .prepare(
      `select u.id, u.email, u.stalwart_account_id as acc
       from users u
       where u.disabled_at is null
         and exists (select 1 from push_subscriptions s where s.user_id = u.id)
         and coalesce((select p.${pref} from push_prefs p where p.user_id = u.id), 1) = 1
       order by u.id`,
    )
    .all() as { id: number; email: string; acc: string }[];
  return rows.map((r) => ({
    id: r.id,
    email: r.email,
    stalwartAccountId: r.acc,
  }));
}

/** Records `key` for the user; false when it was already recorded. */
export function claim(db: Db, userId: number, key: string, now: Date): boolean {
  return (
    db
      .prepare(
        "insert or ignore into push_sent (user_id, key, sent_at) values (?, ?, ?)",
      )
      .run(userId, key, now.toISOString()).changes > 0
  );
}

export const release = (db: Db, userId: number, key: string): void => {
  db.prepare("delete from push_sent where user_id = ? and key = ?").run(
    userId,
    key,
  );
};

export const hasKey = (db: Db, userId: number, key: string): boolean =>
  db
    .prepare("select 1 from push_sent where user_id = ? and key = ?")
    .get(userId, key) !== undefined;

/** Cut to `max` characters so a French payload stays well under 1 KB. */
export const clip = (text: string, max: number): string =>
  text.length <= max ? text : `${text.slice(0, max - 1)}…`;

export type { PushPayload };
