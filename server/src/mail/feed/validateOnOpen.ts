import type { Db } from "../../db/open.ts";
import { mailScope } from "../index/mailScope.ts";

/**
 * A message that answered 404 when opened is gone from its account: drop its
 * row from the index of the account's owner (and only theirs). True when a
 * row was dropped.
 */
export function dropIndexedMessage(
  db: Db,
  accountId: string,
  emailId: string,
): boolean {
  const user = db
    .prepare("select id from users where stalwart_account_id = ?")
    .get(accountId) as { id: number } | undefined;
  if (!user) return false;
  const scope = mailScope(db);
  if (scope.getMessage(user.id, emailId) === null) return false;
  scope.deleteMessages(user.id, [emailId]);
  return true;
}
