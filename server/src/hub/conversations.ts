import { z } from "zod";
import { normalizeAddress } from "../contacts/addresses.ts";
import type { Db } from "../db/open.ts";
import {
  mailScope,
  type ConversationAddress,
  type Direction,
} from "../mail/index/mailScope.ts";
import { prefsByKey } from "./conversationPrefs.ts";
import type { Bound } from "./keyset.ts";
import type { TimelineKeys } from "./timelineKeys.ts";

// The conversation list (HUB-7, D-H2, D-H3). One row per contact (all its
// addresses merged) and one row per address no contact holds. Everything mail
// comes from the caller's own index through mailScope; contacts are shared
// records joined live. Metadata only: no body, no preview.

export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 100;

export type Conversation = {
  key: string;
  contactId: number | null;
  /** The address of an unknown sender; null on a contact row. */
  address: string | null;
  displayName: string;
  lastAt: number;
  lastSubject: string;
  lastDirection: Direction;
  unreadCount: number;
  /** An address of this contact is also held by another contact. */
  ambiguous: boolean;
  /** Pinned by the caller: the row stays on top of the list. */
  pinned: boolean;
  /** Epoch ms the caller snoozed it until; only set on the snoozed view. */
  snoozedUntil: number | null;
};

export type ConversationMessageItem = {
  id: string;
  ts: number;
  threadId: string | null;
  direction: Direction;
  mailboxRole: string | null;
  subject: string;
  hasAttachment: boolean;
  senderVerified: boolean | null;
  unread: boolean;
};

type Key =
  { kind: "contact"; id: number } | { kind: "address"; address: string };

const contactKey = (id: number): string => `c-${id}`;
const addressKey = (address: string): string =>
  `a-${Buffer.from(address, "utf8").toString("base64url")}`;

/** `c-<contact id>` or `a-<base64url of a normalised address>`; null for anything else. */
export function parseKey(key: string): Key | null {
  const contact = /^c-([1-9][0-9]{0,8})$/.exec(key);
  if (contact) return { kind: "contact", id: Number(contact[1]) };
  const address = /^a-([A-Za-z0-9_-]{1,400})$/.exec(key);
  if (!address) return null;
  const decoded = Buffer.from(address[1]!, "base64url").toString("utf8");
  return decoded !== "" && normalizeAddress(decoded) === decoded
    ? { kind: "address", address: decoded }
    : null;
}

const listCursor = z
  .object({
    t: z.number().int().nonnegative(),
    k: z.string().min(1).max(420),
    p: z.union([z.literal(0), z.literal(1)]).default(0),
  })
  .strict();
const messageCursor = z
  .object({ t: z.number().int().nonnegative(), i: z.string().min(1).max(200) })
  .strict();

/** The payload of a sealed cursor of the given shape; RangeError when it is not ours. */
function openCursor<T>(
  keys: TimelineKeys,
  raw: string,
  schema: z.ZodType<T>,
): T {
  const plain = keys.open(raw);
  let value: unknown;
  try {
    value = plain === null ? undefined : JSON.parse(plain);
  } catch {
    value = undefined;
  }
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new RangeError("cursor");
  return parsed.data;
}

const clampLimit = (limit: number): number =>
  Math.min(Math.max(limit, 1), MAX_LIMIT);

type Holder = { contactId: number; ambiguous: boolean };

/** Address to its contact: the oldest holder wins (as `resolveAddress`), with an ambiguity flag. */
function holdersOf(db: Db, addresses: string[]): Map<string, Holder> {
  const out = new Map<string, Holder>();
  if (addresses.length === 0) return out;
  const rows = db
    .prepare(
      `select address_norm, min(contact_id) as contact_id, count(*) as holders
         from contact_addresses
        where address_norm in (select value from json_each(?))
        group by address_norm`,
    )
    .all(JSON.stringify(addresses)) as {
    address_norm: string;
    contact_id: number;
    holders: number;
  }[];
  for (const r of rows) {
    out.set(r.address_norm, {
      contactId: r.contact_id,
      ambiguous: r.holders > 1,
    });
  }
  return out;
}

function namesOf(db: Db, contactIds: number[]): Map<number, string> {
  const out = new Map<number, string>();
  if (contactIds.length === 0) return out;
  const rows = db
    .prepare(
      `select id, first_name, last_name from contact_refs
        where id in (select value from json_each(?))`,
    )
    .all(JSON.stringify(contactIds)) as {
    id: number;
    first_name: string | null;
    last_name: string | null;
  }[];
  for (const r of rows) {
    out.set(r.id, [r.first_name ?? "", r.last_name ?? ""].join(" ").trim());
  }
  return out;
}

type Group = {
  key: string;
  contactId: number | null;
  last: ConversationAddress;
  unread: number;
  ambiguous: boolean;
  addresses: string[];
};

const isNewer = (a: ConversationAddress, b: ConversationAddress): boolean =>
  a.lastAt > b.lastAt ||
  (a.lastAt === b.lastAt && a.lastEmailId > b.lastEmailId);

const byRecency = (a: Conversation, b: Conversation): number =>
  Number(b.pinned) - Number(a.pinned) ||
  b.lastAt - a.lastAt ||
  (a.key < b.key ? 1 : a.key > b.key ? -1 : 0);

/** One page of the caller's conversations, newest first. RangeError on a bad cursor. */
export function listConversations(
  db: Db,
  keys: TimelineKeys,
  userId: number,
  opts: {
    q: string;
    unread: boolean;
    /** List the caller's snoozed conversations instead of the awake ones. */
    snoozed?: boolean;
    cursor: string | null;
    limit: number;
    now?: number;
  },
): { items: Conversation[]; nextCursor: string | null } {
  const cursor =
    opts.cursor === null ? null : openCursor(keys, opts.cursor, listCursor);
  const limit = clampLimit(opts.limit);
  const now = opts.now ?? Date.now();
  const prefs = prefsByKey(db, userId);
  const rows = mailScope(db).conversationAddresses(userId);
  const holders = holdersOf(
    db,
    rows.map((r) => r.address),
  );

  const groups = new Map<string, Group>();
  for (const r of rows) {
    const holder = holders.get(r.address);
    const key =
      holder === undefined
        ? addressKey(r.address)
        : contactKey(holder.contactId);
    const ambiguous = holder?.ambiguous ?? false;
    const g = groups.get(key);
    groups.set(
      key,
      g === undefined
        ? {
            key,
            contactId: holder?.contactId ?? null,
            last: r,
            unread: r.unreadCount,
            ambiguous,
            addresses: [r.address],
          }
        : {
            ...g,
            last: isNewer(r, g.last) ? r : g.last,
            unread: g.unread + r.unreadCount,
            ambiguous: g.ambiguous || ambiguous,
            addresses: [...g.addresses, r.address],
          },
    );
  }

  const names = namesOf(
    db,
    [...groups.values()].flatMap((g) =>
      g.contactId === null ? [] : [g.contactId],
    ),
  );
  const needle = opts.q.trim().toLowerCase();
  const matches = (g: Group, displayName: string): boolean =>
    needle === "" ||
    displayName.toLowerCase().includes(needle) ||
    g.last.lastSubject.toLowerCase().includes(needle) ||
    g.addresses.some((a) => a.includes(needle));

  const all: Conversation[] = [];
  for (const g of groups.values()) {
    const name = g.contactId === null ? "" : (names.get(g.contactId) ?? "");
    const displayName = name !== "" ? name : g.last.address;
    if (opts.unread && g.unread === 0) continue;
    if (!matches(g, displayName)) continue;
    const pref = prefs.get(g.key);
    const asleep =
      pref?.snoozedUntil !== null &&
      pref?.snoozedUntil !== undefined &&
      pref.snoozedUntil > now;
    // A snooze that has passed no longer hides the row: it returns by itself.
    if (asleep !== (opts.snoozed === true)) continue;
    all.push({
      key: g.key,
      contactId: g.contactId,
      address: g.contactId === null ? g.last.address : null,
      displayName,
      lastAt: g.last.lastAt,
      lastSubject: g.last.lastSubject,
      lastDirection: g.last.lastDirection,
      unreadCount: g.unread,
      ambiguous: g.ambiguous,
      pinned: pref?.pinnedAt != null,
      snoozedUntil: asleep ? (pref?.snoozedUntil ?? null) : null,
    });
  }
  all.sort(byRecency);

  const rest =
    cursor === null
      ? all
      : all.filter((c) => {
          const p = Number(c.pinned);
          return (
            p < cursor.p ||
            (p === cursor.p &&
              (c.lastAt < cursor.t ||
                (c.lastAt === cursor.t && c.key < cursor.k)))
          );
        });
  const items = rest.slice(0, limit);
  const last = items[items.length - 1];
  return {
    items,
    nextCursor:
      rest.length > limit && last !== undefined
        ? keys.seal(
            JSON.stringify({
              t: last.lastAt,
              k: last.key,
              p: Number(last.pinned),
            }),
          )
        : null,
  };
}

/**
 * One page of the caller's messages of a conversation, newest first. Null
 * when the key names a contact that does not exist. RangeError on a bad cursor.
 */
export function conversationThread(
  db: Db,
  keys: TimelineKeys,
  userId: number,
  key: Key,
  opts: { cursor: string | null; limit: number },
): { items: ConversationMessageItem[]; nextCursor: string | null } | null {
  let addresses: string[];
  if (key.kind === "address") {
    addresses = [key.address];
  } else {
    if (!db.prepare("select 1 from contact_refs where id = ?").get(key.id)) {
      return null;
    }
    addresses = (
      db
        .prepare(
          "select address_norm from contact_addresses where contact_id = ? order by address_norm",
        )
        .all(key.id) as { address_norm: string }[]
    ).map((r) => r.address_norm);
  }
  const cursor =
    opts.cursor === null ? null : openCursor(keys, opts.cursor, messageCursor);
  const limit = clampLimit(opts.limit);
  const bound: Bound | null =
    cursor === null ? null : { ts: cursor.t, id: cursor.i, tie: "id" };
  const rows = mailScope(db).conversationMessages(
    userId,
    addresses,
    bound,
    limit + 1,
  );
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    items: page.map((m) => ({
      id: m.emailId,
      ts: m.receivedAt,
      threadId: m.threadId,
      direction: m.direction,
      mailboxRole: m.mailboxRole,
      subject: m.subject,
      hasAttachment: m.hasAttachment,
      senderVerified: m.senderVerified,
      unread: m.unread,
    })),
    nextCursor:
      rows.length > limit && last !== undefined
        ? keys.seal(JSON.stringify({ t: last.receivedAt, i: last.emailId }))
        : null,
  };
}
