// Folder management of one account over JMAP `Mailbox/set`: create, rename,
// subscribe, destroy. Only these properties are ever sent; the caller's body is
// never copied. Stalwart refuses to destroy a folder that holds messages, and
// the refusal reaches the screen (jmap/set.ts).

import type { StalwartAdminClient } from "../../stalwart/admin/index.ts";
import { parseSetFailures, type JsonObject } from "../../stalwart/client.ts";
import { JmapProtocolError } from "../../stalwart/errors.ts";
import { failureToHttpError } from "./set.ts";

const first = <T>(map: Record<string, T>): T | undefined =>
  Object.values(map)[0];

export async function createMailbox(
  admin: StalwartAdminClient,
  accountId: string,
  input: { name: string; parentId?: string | null; role?: "archive" },
): Promise<string> {
  const answer = await admin.mail("Mailbox/set", {
    accountId,
    create: {
      new: {
        name: input.name,
        parentId: input.parentId ?? null,
        ...(input.role ? { role: input.role } : {}),
      },
    },
  });
  const failure = first(parseSetFailures(answer.notCreated));
  if (failure) throw failureToHttpError(failure);
  const created = (answer.created as Record<string, JsonObject> | undefined)
    ?.new;
  if (!created || typeof created.id !== "string") {
    throw new JmapProtocolError("Invalid JMAP answer: Mailbox/set created");
  }
  return created.id;
}

export async function updateMailbox(
  admin: StalwartAdminClient,
  accountId: string,
  mailboxId: string,
  patch: { name?: string; isSubscribed?: boolean; role?: "archive" },
): Promise<void> {
  const update: JsonObject = {};
  if (patch.name !== undefined) update.name = patch.name;
  if (patch.role !== undefined) update.role = patch.role;
  if (patch.isSubscribed !== undefined)
    update.isSubscribed = patch.isSubscribed;
  const answer = await admin.mail("Mailbox/set", {
    accountId,
    update: { [mailboxId]: update },
  });
  const failure = first(parseSetFailures(answer.notUpdated));
  if (failure) throw failureToHttpError(failure);
}

export async function destroyMailbox(
  admin: StalwartAdminClient,
  accountId: string,
  mailboxId: string,
): Promise<void> {
  const answer = await admin.mail("Mailbox/set", {
    accountId,
    destroy: [mailboxId],
  });
  const failure = first(parseSetFailures(answer.notDestroyed));
  if (failure) throw failureToHttpError(failure);
}
