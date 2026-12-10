// Actions on messages, over JMAP `Email/set`. The set of changes is closed:
// a keyword patch (`keywords/$seen`...), a mailbox patch (`mailboxIds/<id>`) or
// a destroy. Nothing a caller sends is copied into a patch: the body names an
// action and an optional folder, and this file builds the patches.

import type { StalwartAdminClient } from "../../stalwart/admin/index.ts";
import { parseSetFailures, type JsonObject } from "../../stalwart/client.ts";
import { HttpError } from "../../errors.ts";
import { getEmails } from "./email.ts";
import { ensureArchive } from "./archive.ts";
import { listMailboxes } from "./mailbox.ts";

export const MESSAGE_ACTIONS = [
  "markRead",
  "markUnread",
  "flag",
  "unflag",
  "move",
  "archive",
  "trash",
  "destroy",
] as const;
export type MessageAction = (typeof MESSAGE_ACTIONS)[number];

/** Keywords a patch may touch. */
export const ALLOWED_KEYWORDS = [
  "$seen",
  "$flagged",
  "$answered",
  "$forwarded",
  "$junk",
  "$notjunk",
] as const;

const MAILBOX_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Throws unless the patch is a keyword of the closed list or a `mailboxIds/<id>`. */
export function assertClosedPatch(patch: JsonObject): void {
  for (const [path, value] of Object.entries(patch)) {
    const [root, leaf, ...rest] = path.split("/");
    const keyword =
      root === "keywords" &&
      (ALLOWED_KEYWORDS as readonly string[]).includes(leaf ?? "") &&
      (typeof value === "boolean" || value === null);
    const mailbox =
      root === "mailboxIds" &&
      MAILBOX_ID.test(leaf ?? "") &&
      (value === true || value === null);
    if (rest.length > 0 || !(keyword || mailbox)) {
      throw new HttpError(400, "This change is not allowed.");
    }
  }
}

export type ActionFailure = { id: string; type: string; message: string };
export type ActionResult = { updated: string[]; failed: ActionFailure[] };

const KEYWORD_ACTIONS: Record<string, JsonObject> = {
  markRead: { "keywords/$seen": true },
  markUnread: { "keywords/$seen": null },
  flag: { "keywords/$flagged": true },
  unflag: { "keywords/$flagged": null },
};

type SetAnswer = { updated: string[]; failed: ActionFailure[] };

function readSetAnswer(
  answer: JsonObject,
  successKey: "updated" | "destroyed",
): SetAnswer {
  const done = answer[successKey];
  const ok = Array.isArray(done)
    ? (done as string[])
    : done && typeof done === "object"
      ? Object.keys(done)
      : [];
  const failures = parseSetFailures(
    successKey === "updated" ? answer.notUpdated : answer.notDestroyed,
  );
  return {
    updated: ok,
    failed: Object.values(failures).map((f) => ({
      id: f.id,
      type: f.type,
      message: f.description ?? f.type,
    })),
  };
}

/**
 * The folder id to move into, checked against the folders of THIS account
 * before any `Email/set` is sent: an id of another account never leaves.
 */
async function targetMailbox(
  admin: StalwartAdminClient,
  accountId: string,
  action: MessageAction,
  mailboxId: string | undefined,
): Promise<string> {
  const boxes = await listMailboxes(admin, accountId);
  if (action === "move") {
    if (mailboxId === undefined)
      throw new HttpError(400, "A folder is required.");
    if (!boxes.some((b) => b.id === mailboxId)) {
      throw new HttpError(400, "Unknown folder.");
    }
    return mailboxId;
  }
  if (action === "archive") {
    // Archives exists from the first listing; this also covers a first archive.
    const archive = (await ensureArchive(admin, accountId, boxes)).find(
      (b) => b.role === "archive",
    );
    if (!archive)
      throw new HttpError(409, "This mailbox has no Archive folder.");
    return archive.id;
  }
  const found = boxes.find((b) => b.role === "trash");
  if (!found) throw new HttpError(409, "This mailbox has no Trash folder.");
  return found.id;
}

/** Run one action on a list of messages of one account. */
export async function applyMessageAction(
  admin: StalwartAdminClient,
  accountId: string,
  action: MessageAction,
  ids: readonly string[],
  mailboxId?: string,
): Promise<ActionResult> {
  if (action === "destroy") {
    const answer = await admin.mail("Email/set", { accountId, destroy: ids });
    return readSetAnswer(answer, "destroyed");
  }

  const update: Record<string, JsonObject> = {};
  const failed: ActionFailure[] = [];
  const keywordPatch = KEYWORD_ACTIONS[action];
  if (keywordPatch) {
    for (const id of ids) update[id] = { ...keywordPatch };
  } else {
    const target = await targetMailbox(admin, accountId, action, mailboxId);
    const current = await getEmails(admin, accountId, ids, ["mailboxIds"]);
    const byId = new Map(current.map((e) => [e.id as string, e]));
    for (const id of ids) {
      const email = byId.get(id);
      if (!email) {
        failed.push({ id, type: "notFound", message: "Not found." });
        continue;
      }
      const from = Object.keys((email.mailboxIds ?? {}) as JsonObject);
      update[id] = {
        [`mailboxIds/${target}`]: true,
        ...Object.fromEntries(
          from
            .filter((m) => m !== target)
            .map((m) => [`mailboxIds/${m}`, null]),
        ),
      };
    }
  }
  for (const patch of Object.values(update)) assertClosedPatch(patch);
  if (Object.keys(update).length === 0) return { updated: [], failed };

  const answer = await admin.mail("Email/set", { accountId, update });
  const result = readSetAnswer(answer, "updated");
  return { updated: result.updated, failed: [...failed, ...result.failed] };
}
