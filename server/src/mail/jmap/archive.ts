// Every mailbox shows an Archive folder (JMAP role "archive"), even before the
// first archive. Idempotent and safe under concurrent calls: a refused create
// or update is followed by a re-read, never by a second folder.

import type { StalwartAdminClient } from "../../stalwart/admin/index.ts";
import { HttpError } from "../../errors.ts";
import { createMailbox, updateMailbox } from "./folders.ts";
import { listMailboxes, type Mailbox } from "./mailbox.ts";

const hasArchive = (boxes: Mailbox[]) =>
  boxes.some((b) => b.role === "archive");
const LOOKS_LIKE_ARCHIVE = /^archives?$/i;

/** `boxes` (the account's mailboxes) with an Archive folder guaranteed when Stalwart allows it. */
export async function ensureArchive(
  admin: StalwartAdminClient,
  accountId: string,
  boxes: Mailbox[],
): Promise<Mailbox[]> {
  if (hasArchive(boxes)) return boxes;
  const custom = boxes.find(
    (b) =>
      b.parentId === null && b.role === null && LOOKS_LIKE_ARCHIVE.test(b.name),
  );
  try {
    if (custom)
      await updateMailbox(admin, accountId, custom.id, { role: "archive" });
    else
      await createMailbox(admin, accountId, {
        name: "Archive",
        role: "archive",
      });
  } catch (error) {
    // Lost a race: the role is taken (400 invalidProperties) or the name
    // exists (409). The re-read decides; anything else is surfaced.
    const raced =
      error instanceof HttpError &&
      (error.statusCode === 400 || error.statusCode === 409);
    if (!raced) throw error;
  }
  const fresh = await listMailboxes(admin, accountId);
  if (!hasArchive(fresh)) {
    throw new HttpError(409, "This mailbox has no Archive folder.");
  }
  return fresh;
}
