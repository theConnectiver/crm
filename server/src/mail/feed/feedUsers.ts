import type { Db } from "../../db/open.ts";
import type { FeedUser } from "./backfill.ts";

/**
 * The users whose mailbox the backfill fills: every enabled CRM user, with the
 * Stalwart account of their mailbox. A user whose backfill is done costs one
 * local read per pass, no JMAP call.
 */
export function enabledFeedUsers(db: Db): FeedUser[] {
  const rows = db
    .prepare(
      `select id, stalwart_account_id as account_id
         from users
        where disabled_at is null
        order by id`,
    )
    .all() as { id: number; account_id: string }[];
  return rows.map((r) => ({ userId: r.id, accountId: r.account_id }));
}

/** The enabled CRM user whose mailbox is this Stalwart account, or null. */
export function userIdOfAccount(db: Db, accountId: string): number | null {
  const row = db
    .prepare(
      "select id from users where stalwart_account_id = ? and disabled_at is null",
    )
    .get(accountId) as { id: number } | undefined;
  return row ? row.id : null;
}
