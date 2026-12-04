import type { Db } from "../../db/open.ts";
import { mailScope } from "./mailScope.ts";

/** Remove a user's private mail index, by CRM user id. */
export function purgeMailIndex(db: Db, userId: number): void {
  mailScope(db).purgeUser(userId);
}

/** Same, by Stalwart account id: the disable path knows the account, not the user row. */
export function purgeMailIndexOf(db: Db, accountId: string): void {
  const user = db
    .prepare("select id from users where stalwart_account_id = ?")
    .get(accountId) as { id: number } | undefined;
  if (user) purgeMailIndex(db, user.id);
}
