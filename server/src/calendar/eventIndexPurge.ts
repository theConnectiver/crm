import type { Db } from "../db/open.ts";
import { eventScope } from "./eventIndex.ts";

/** Remove a user's private event index, by CRM user id. */
export function purgeEventIndex(db: Db, userId: number): void {
  eventScope(db).purgeUser(userId);
}

/** Same, by Stalwart account id: the disable path knows the account, not the user row. */
export function purgeEventIndexOf(db: Db, accountId: string): void {
  const user = db
    .prepare("select id from users where stalwart_account_id = ?")
    .get(accountId) as { id: number } | undefined;
  if (user) purgeEventIndex(db, user.id);
}
