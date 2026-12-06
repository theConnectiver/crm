import type { Db } from "../../db/open.ts";
import { mailScope } from "../index/mailScope.ts";
import type { FeedLog } from "./backfill.ts";
import { userIdOfAccount } from "./feedUsers.ts";

/**
 * After the CRM marked messages read or unread in Stalwart, follow it in the
 * private index at once (HUB-3c). The user is the owner of the account (a
 * super-admin acting on someone else's mailbox updates THAT user's rows, never
 * their own). A failure here never fails the action: the reconcile corrects the
 * flag on its next pass. Nothing about the messages is logged.
 */
export function followReadState(
  db: Db,
  accountId: string,
  emailIds: readonly string[],
  unread: boolean,
  log?: FeedLog,
): void {
  if (emailIds.length === 0) return;
  try {
    const userId = userIdOfAccount(db, accountId);
    if (userId === null) return;
    mailScope(db).setUnread(userId, [...emailIds], unread);
  } catch (error) {
    const name = error instanceof Error ? error.name : "Error";
    log?.warn(`mail-index: read state not updated (${name})`);
  }
}
