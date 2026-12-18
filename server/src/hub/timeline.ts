import { z } from "zod";
import { eventScope } from "../calendar/eventIndex.ts";
import type { Db } from "../db/open.ts";
import { mailScope } from "../mail/index/mailScope.ts";
import { listForContactTimeline } from "../mail/links/links.ts";
import { boundClause, msOf, type Bound } from "./keyset.ts";
import type { TimelineKeys } from "./timelineKeys.ts";

// The contact timeline (HUB-6, D-H1, D-H3). Mails come from the caller's own
// index (mailScope), events from the event index (eventScope, other users'
// events redacted there), notes, tasks and deals are shared records joined
// live, mail links only for their owner. No body anywhere.

export const KINDS = [
  "mail",
  "event",
  "invitation",
  "note",
  "task",
  "deal",
  "link",
  "detected",
] as const;
export type Kind = (typeof KINDS)[number];

export const DEFAULT_LIMIT = 30;
export const MAX_LIMIT = 100;

export type TimelineItem = { id: string; kind: Kind; ts: number } & Record<
  string,
  unknown
>;

const cursorSchema = z
  .object({
    t: z.number().int().nonnegative(),
    k: z.enum(KINDS),
    i: z.string().min(1).max(200),
  })
  .strict();
type Cursor = z.infer<typeof cursorSchema>;

const encodeCursor = (keys: TimelineKeys, c: Cursor): string =>
  keys.seal(JSON.stringify(c));

/** Open a sealed cursor; null when it is not one of ours (or was tampered). */
function decodeCursor(keys: TimelineKeys, raw: string): Cursor | null {
  const plain = keys.open(raw);
  if (plain === null) return null;
  try {
    const parsed = cursorSchema.safeParse(JSON.parse(plain));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** The bound a source of `kind` must respect: kinds sort descending at equal ts. */
function boundFor(kind: Kind, cursor: Cursor | null): Bound | null {
  if (cursor === null) return null;
  const tie = kind > cursor.k ? "none" : kind < cursor.k ? "all" : "id";
  return { ts: cursor.t, id: cursor.i, tie };
}

type Row = Record<string, unknown>;

function notes(db: Db, contactId: number, bound: Bound | null, limit: number) {
  const ts = msOf("n.date");
  const b = boundClause(bound, ts, "cast(n.id as text)");
  return db
    .prepare(
      `select n.id, ${ts} as ts, n.text, n.status, u.email as owner_email, n.owner_id
         from contact_notes n left join users u on u.id = n.owner_id
        where n.contact_id = ? and ${b.sql}
        order by ts desc, cast(n.id as text) desc limit ?`,
    )
    .all(contactId, ...b.params, limit) as Row[];
}

function tasks(db: Db, contactId: number, bound: Bound | null, limit: number) {
  const ts = msOf("t.created_at");
  const b = boundClause(bound, ts, "cast(t.id as text)");
  return db
    .prepare(
      `select t.id, ${ts} as ts, t.text, t.type, t.due_date, t.done_date,
              u.email as owner_email, t.owner_id
         from tasks t left join users u on u.id = t.owner_id
        where t.contact_id = ? and ${b.sql}
        order by ts desc, cast(t.id as text) desc limit ?`,
    )
    .all(contactId, ...b.params, limit) as Row[];
}

function deals(db: Db, contactId: number, bound: Bound | null, limit: number) {
  const match = `exists (select 1 from json_each(coalesce(d.contact_ids, '[]')) j where j.value = ?)`;
  const b = boundClause(bound, "ts", "id");
  return db
    .prepare(
      `select * from (
         select ${msOf("d.created_at")} as ts, 'c' || d.id as id, d.id as deal_id,
                d.name, 'created' as change, null as from_stage, d.stage as to_stage
           from deals d where ${match}
         union all
         select ${msOf("a.at")}, 'a' || a.id, d.id, d.name, 'stage',
                json_extract(a.before_json, '$.stage'),
                json_extract(a.after_json, '$.stage')
           from audit_log a join deals d on d.id = a.record_id
          where a.entity = 'deals' and a.action = 'update'
            and json_extract(a.before_json, '$.stage') is not json_extract(a.after_json, '$.stage')
            and ${match}
       ) where ${b.sql}
       order by ts desc, id desc limit ?`,
    )
    .all(contactId, contactId, ...b.params, limit) as Row[];
}

/** One page of a contact's timeline, newest first. */
export function contactTimeline(
  db: Db,
  keys: TimelineKeys,
  userId: number,
  contactId: number,
  opts: {
    kinds: readonly Kind[];
    cursor: string | null;
    limit: number;
    /** Owners whose e-mail the caller may read (users read scope); null: all. */
    emailOwners?: readonly number[] | null;
  },
): { items: TimelineItem[]; nextCursor: string | null } {
  const cursor = opts.cursor === null ? null : decodeCursor(keys, opts.cursor);
  if (opts.cursor !== null && cursor === null) throw new RangeError("cursor");
  const limit = Math.min(Math.max(opts.limit, 1), MAX_LIMIT);
  const want = limit + 1;
  const wanted = new Set<Kind>(opts.kinds);
  const addresses = (
    db
      .prepare(
        "select address_norm from contact_addresses where contact_id = ? order by address_norm",
      )
      .all(contactId) as { address_norm: string }[]
  ).map((r) => r.address_norm);

  const emailOwners = opts.emailOwners ?? null;
  const emailOf = (row: Row): unknown =>
    emailOwners === null ||
    (typeof row["owner_id"] === "number" &&
      emailOwners.includes(row["owner_id"]))
      ? row["owner_email"]
      : null;
  const items: TimelineItem[] = [];
  if (wanted.has("mail")) {
    for (const m of mailScope(db).timelineByAddresses(
      userId,
      addresses,
      boundFor("mail", cursor),
      want,
    )) {
      items.push({
        id: m.emailId,
        kind: "mail",
        ts: m.receivedAt,
        threadId: m.threadId,
        direction: m.direction,
        mailboxRole: m.mailboxRole,
        subject: m.subject,
        hasAttachment: m.hasAttachment,
        senderVerified: m.senderVerified,
      });
    }
  }
  if (wanted.has("event")) {
    for (const e of eventScope(db).timelineByAddresses(
      userId,
      addresses,
      boundFor("event", cursor),
      want,
    )) {
      items.push({
        id: e.mine ? (e.uid as string) : keys.opaque(e.key),
        kind: "event",
        ts: e.start,
        // The keyset key must be the sort key, not the exposed id.
        sortKey: e.key,
        end: e.end,
        mine: e.mine,
        title: e.title,
        status: e.status,
        ownerEmail: emailOf({ owner_id: e.ownerId, owner_email: e.ownerEmail }),
      });
    }
  }
  if (wanted.has("invitation")) {
    for (const i of mailScope(db).invitationsByAddresses(
      userId,
      addresses,
      boundFor("invitation", cursor),
      want,
    )) {
      items.push({
        id: i.emailId,
        kind: "invitation",
        ts: i.receivedAt,
        action: i.action,
        eventId: i.uid,
      });
    }
  }
  if (wanted.has("detected")) {
    for (const d of mailScope(db).detectedByAddresses(
      userId,
      addresses,
      boundFor("detected", cursor),
      want,
    )) {
      items.push({
        id: d.emailId,
        kind: "detected",
        ts: d.receivedAt,
        action: d.action,
        logId: d.logId,
        subject: d.subject,
        start: d.start,
      });
    }
  }
  if (wanted.has("note")) {
    for (const n of notes(db, contactId, boundFor("note", cursor), want)) {
      items.push({
        id: String(n["id"]),
        kind: "note",
        ts: n["ts"] as number,
        text: n["text"],
        status: n["status"],
        ownerEmail: emailOf(n),
      });
    }
  }
  if (wanted.has("task")) {
    for (const t of tasks(db, contactId, boundFor("task", cursor), want)) {
      items.push({
        id: String(t["id"]),
        kind: "task",
        ts: t["ts"] as number,
        text: t["text"],
        type: t["type"],
        dueDate: t["due_date"],
        doneDate: t["done_date"],
        ownerEmail: emailOf(t),
      });
    }
  }
  if (wanted.has("deal")) {
    for (const d of deals(db, contactId, boundFor("deal", cursor), want)) {
      items.push({
        id: String(d["id"]),
        kind: "deal",
        ts: d["ts"] as number,
        dealId: d["deal_id"],
        name: d["name"],
        change: d["change"],
        fromStage: d["from_stage"],
        toStage: d["to_stage"],
      });
    }
  }
  if (wanted.has("link")) {
    for (const l of listForContactTimeline(
      db,
      userId,
      contactId,
      boundFor("link", cursor),
      want,
    )) {
      items.push({
        id: String(l.id),
        kind: "link",
        ts: l.ts,
        accountId: l.account_id,
        messageId: l.message_id,
        threadId: l.thread_id,
        entityType: l.entity_type,
        entityId: l.entity_id,
      });
    }
  }

  // Sort key: the id, except for another user's event whose id is opaque.
  const keyOf = (i: TimelineItem): string =>
    typeof i["sortKey"] === "string" ? i["sortKey"] : i.id;
  items.sort(
    (a, b) =>
      b.ts - a.ts ||
      (a.kind < b.kind ? 1 : a.kind > b.kind ? -1 : 0) ||
      (keyOf(a) < keyOf(b) ? 1 : keyOf(a) > keyOf(b) ? -1 : 0),
  );
  const page = items.slice(0, limit);
  const last = page[page.length - 1];
  const more = items.length > limit && last !== undefined;
  return {
    items: page.map(({ sortKey: _s, ...rest }) => rest as TimelineItem),
    nextCursor: more
      ? encodeCursor(keys, { t: last.ts, k: last.kind, i: keyOf(last) })
      : null,
  };
}
