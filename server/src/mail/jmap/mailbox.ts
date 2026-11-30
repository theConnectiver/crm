// Mailboxes of one account over JMAP Mail, through the administration client
// (`stalwartAs(actor)`) with the target `accountId` (ADR-010, V1 B(a)). Whether
// the caller may reach that account is decided before, by mail/access.ts.

import type { StalwartAdminClient } from "../../stalwart/admin/index.ts";
import { JmapProtocolError } from "../../stalwart/errors.ts";

export type Mailbox = {
  id: string;
  name: string;
  parentId: string | null;
  /** JMAP role: "inbox", "sent", "drafts", "trash", "junk", "archive" or null. */
  role: string | null;
  sortOrder: number;
  totalEmails: number;
  unreadEmails: number;
  isSubscribed: boolean;
};

const PROPERTIES = [
  "id",
  "name",
  "parentId",
  "role",
  "sortOrder",
  "totalEmails",
  "unreadEmails",
  "isSubscribed",
];

const num = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;

function parseMailbox(raw: unknown): Mailbox {
  const o = raw as Record<string, unknown> | null;
  if (!o || typeof o.id !== "string" || typeof o.name !== "string") {
    throw new JmapProtocolError("Invalid JMAP answer: mailbox without id");
  }
  return {
    id: o.id,
    name: o.name,
    parentId: typeof o.parentId === "string" ? o.parentId : null,
    role: typeof o.role === "string" ? o.role : null,
    sortOrder: num(o.sortOrder),
    totalEmails: num(o.totalEmails),
    unreadEmails: num(o.unreadEmails),
    isSubscribed: o.isSubscribed !== false,
  };
}

/** All mailboxes of the account, in server order. */
export async function listMailboxes(
  admin: StalwartAdminClient,
  accountId: string,
): Promise<Mailbox[]> {
  const answer = await admin.mail("Mailbox/get", {
    accountId,
    ids: null,
    properties: PROPERTIES,
  });
  if (!Array.isArray(answer.list)) {
    throw new JmapProtocolError("Invalid JMAP answer: Mailbox/get list");
  }
  return answer.list.map(parseMailbox);
}
