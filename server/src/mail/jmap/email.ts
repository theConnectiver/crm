// Emails of one account over JMAP Mail (`Email/query`, `get`, `set`, blobs),
// through the administration client with the target `accountId`. The caller
// has already been authorized for that account (mail/access.ts).

import type { StalwartAdminClient } from "../../stalwart/admin/index.ts";
import {
  parseSetFailures,
  throwOnSetFailures,
  type JsonObject,
  type SetResult,
} from "../../stalwart/client.ts";
import { JmapProtocolError } from "../../stalwart/errors.ts";

export const LIST_PROPERTIES = [
  "id",
  "threadId",
  "mailboxIds",
  "keywords",
  "from",
  "to",
  "subject",
  "receivedAt",
  "size",
  "preview",
  "hasAttachment",
];

export const DEFAULT_PAGE = 50;
export const MAX_PAGE = 200;
/** Largest blob the CRM downloads for one request. */
export const MAX_BLOB_BYTES = 25 * 1024 * 1024;

export const SORT_PROPERTIES = [
  "receivedAt",
  "from",
  "subject",
  "size",
] as const;
export type SortProperty = (typeof SORT_PROPERTIES)[number];

export type EmailQuery = {
  mailboxId?: string;
  /** Sort property; newest first (`receivedAt`, descending) by default. */
  sortBy?: SortProperty;
  ascending?: boolean;
  /** Full-text filter. */
  text?: string;
  /** Only emails received at or after this ISO date-time (RFC 8621 `after`). */
  after?: string;
  /** Only emails received before this ISO date-time (RFC 8621 `before`). */
  before?: string;
  hasAttachment?: boolean;
  /** Only emails not yet read (`notKeyword: $seen`). */
  unread?: boolean;
  /** Only flagged emails (`hasKeyword: $flagged`). */
  flagged?: boolean;
  from?: string;
  subject?: string;
  position?: number;
  limit?: number;
};

export type EmailPage = { ids: string[]; total: number; position: number };

const isStringList = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === "string");

/** Ids of the matching emails, newest first. */
export async function queryEmails(
  admin: StalwartAdminClient,
  accountId: string,
  query: EmailQuery = {},
): Promise<EmailPage> {
  const filter: JsonObject = {};
  if (query.mailboxId !== undefined) filter.inMailbox = query.mailboxId;
  if (query.text !== undefined && query.text !== "") filter.text = query.text;
  if (query.after !== undefined) filter.after = query.after;
  if (query.before !== undefined) filter.before = query.before;
  if (query.hasAttachment === true) filter.hasAttachment = true;
  if (query.unread === true) filter.notKeyword = "$seen";
  if (query.flagged === true) filter.hasKeyword = "$flagged";
  if (query.from) filter.from = query.from;
  if (query.subject) filter.subject = query.subject;
  const answer = await admin.mail("Email/query", {
    accountId,
    filter,
    sort: [
      {
        property: query.sortBy ?? "receivedAt",
        isAscending: query.ascending ?? false,
      },
    ],
    position: query.position ?? 0,
    limit: Math.min(query.limit ?? DEFAULT_PAGE, MAX_PAGE),
    calculateTotal: true,
  });
  if (!isStringList(answer.ids)) {
    throw new JmapProtocolError("Invalid JMAP answer: Email/query ids");
  }
  return {
    ids: answer.ids,
    total: typeof answer.total === "number" ? answer.total : answer.ids.length,
    position: typeof answer.position === "number" ? answer.position : 0,
  };
}

/** The emails with these ids; ids that do not exist are left out. */
export async function getEmails(
  admin: StalwartAdminClient,
  accountId: string,
  ids: readonly string[],
  properties: readonly string[] = LIST_PROPERTIES,
): Promise<JsonObject[]> {
  if (ids.length === 0) return [];
  const answer = await admin.mail("Email/get", {
    accountId,
    ids,
    properties,
  });
  if (!Array.isArray(answer.list)) {
    throw new JmapProtocolError("Invalid JMAP answer: Email/get list");
  }
  return answer.list as JsonObject[];
}

/**
 * Apply patches to emails (keywords, `mailboxIds/<id>`). A refused patch
 * throws JmapSetError.
 */
export async function updateEmails(
  admin: StalwartAdminClient,
  accountId: string,
  update: Record<string, JsonObject>,
): Promise<SetResult> {
  const r = await admin.mail("Email/set", { accountId, update });
  return throwOnSetFailures({
    oldState: typeof r.oldState === "string" ? r.oldState : "",
    newState: typeof r.newState === "string" ? r.newState : "",
    created: {},
    updated: (r.updated as SetResult["updated"] | undefined) ?? {},
    destroyed: [],
    notCreated: {},
    notUpdated: parseSetFailures(r.notUpdated),
    notDestroyed: {},
  });
}

/** Bytes of a blob of this account (an attachment or a raw message). */
export function downloadBlob(
  admin: StalwartAdminClient,
  accountId: string,
  blobId: string,
) {
  return admin.downloadBlob(accountId, blobId, MAX_BLOB_BYTES);
}
