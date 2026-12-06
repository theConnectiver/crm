import type { StalwartAdminClient } from "../../stalwart/admin/index.ts";
import type { JsonObject } from "../../stalwart/client.ts";
import type { MailHeaders } from "../index/indexWriter.ts";
import { MAX_SUBJECT, type Direction } from "../index/mailScope.ts";
import { getEmails } from "../jmap/email.ts";
import { listMailboxes } from "../jmap/mailbox.ts";

// Headers of one mailbox for the private index (HUB-4). Headers only: no
// body, no preview; the only keyword that is used is `$seen`, read into the
// unread flag (HUB-3b). Whatever Stalwart answers is untrusted, so
// every field is checked and clipped here, before the writer sees it.

/** The only properties the index ever asks Stalwart for. */
export const HEADER_PROPERTIES = [
  "id",
  "threadId",
  "mailboxIds",
  "keywords",
  "from",
  "to",
  "cc",
  "subject",
  "receivedAt",
  "hasAttachment",
] as const;

/** Folders whose messages the index leaves out. */
export const EXCLUDED_ROLES: ReadonlySet<string> = new Set([
  "trash",
  "junk",
  "drafts",
]);

/** Per header (from, to, cc): addresses kept, and longest address accepted. */
export const MAX_ADDRESSES = 100;
export const MAX_ADDRESS_LENGTH = 320;

const ID = /^[A-Za-z0-9_-]{1,64}$/;

const isObject = (v: unknown): v is JsonObject =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Folder id to JMAP role (null for a folder without a role). */
export type RoleMap = ReadonlyMap<string, string | null>;

export async function loadRoles(
  admin: StalwartAdminClient,
  accountId: string,
): Promise<RoleMap> {
  const boxes = await listMailboxes(admin, accountId);
  return new Map(boxes.map((m) => [m.id, m.role] as const));
}

/** A message in the Sent folder is outgoing; everything else is incoming. */
export const directionOf = (role: string | null): Direction =>
  role === "sent" ? "out" : "in";

/**
 * Unread for the index: an incoming message without the `$seen` keyword.
 * Outgoing mail is never unread (the sender wrote it).
 */
export const unreadOf = (keywords: unknown, direction: Direction): boolean =>
  direction === "in" && !(isObject(keywords) && keywords.$seen === true);

/**
 * Where a message sits for the index: its folders without trash, junk and
 * drafts; the one with the lowest id gives the role. Null when no folder is
 * left (the message is not indexed).
 */
export function placeOf(
  mailboxIds: unknown,
  roles: RoleMap,
): { role: string | null } | null {
  if (!isObject(mailboxIds)) return null;
  const kept = Object.entries(mailboxIds)
    .filter(([, member]) => member === true)
    .map(([id]) => id)
    .filter((id) => !EXCLUDED_ROLES.has(roles.get(id) ?? ""))
    .sort();
  const first = kept[0];
  return first === undefined ? null : { role: roles.get(first) ?? null };
}

/**
 * Whether the message sits in an inbox, whatever its other folders: the index
 * keeps one folder per message (placeOf), but a message in the inbox and a
 * folder with a lower id is still new inbox mail.
 */
export function inInboxOf(mailboxIds: unknown, roles: RoleMap): boolean {
  if (!isObject(mailboxIds)) return false;
  return Object.entries(mailboxIds).some(
    ([id, member]) => member === true && roles.get(id) === "inbox",
  );
}

/** Valid addresses of one header, at most MAX_ADDRESSES. */
export function addressList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    const email = isObject(item) ? item.email : undefined;
    if (typeof email === "string" && email.length <= MAX_ADDRESS_LENGTH) {
      out.push(email);
    }
    if (out.length === MAX_ADDRESSES) break;
  }
  return out;
}

export type FetchedHeaders = {
  headers: MailHeaders[];
  /** Ids asked for that produced no row (excluded folder, bad id or date, gone). */
  skipped: number;
  /** Oldest valid `receivedAt` (epoch ms) among ALL messages answered, indexed or not. */
  oldest: number | null;
};

/** Fetch the headers of up to 200 messages and turn them into index rows. */
export async function fetchHeaders(
  admin: StalwartAdminClient,
  accountId: string,
  ids: readonly string[],
  roles: RoleMap,
): Promise<FetchedHeaders> {
  const list = await getEmails(admin, accountId, ids, HEADER_PROPERTIES);
  const headers: MailHeaders[] = [];
  let oldest: number | null = null;
  for (const raw of list) {
    const received =
      typeof raw.receivedAt === "string"
        ? Date.parse(raw.receivedAt)
        : Number.NaN;
    if (Number.isFinite(received) && (oldest === null || received < oldest)) {
      oldest = received;
    }
    const id = raw.id;
    const place = placeOf(raw.mailboxIds, roles);
    if (
      typeof id !== "string" ||
      !ID.test(id) ||
      !Number.isFinite(received) ||
      place === null
    ) {
      continue;
    }
    const direction = directionOf(place.role);
    headers.push({
      emailId: id,
      threadId:
        typeof raw.threadId === "string" && ID.test(raw.threadId)
          ? raw.threadId
          : null,
      receivedAt: received,
      direction,
      mailboxRole: place.role,
      subject:
        typeof raw.subject === "string"
          ? raw.subject.slice(0, MAX_SUBJECT)
          : "",
      hasAttachment: raw.hasAttachment === true,
      unread: unreadOf(raw.keywords, direction),
      from: addressList(raw.from),
      to: addressList(raw.to),
      cc: addressList(raw.cc),
    });
  }
  return { headers, skipped: ids.length - headers.length, oldest };
}
