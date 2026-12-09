import type { Db } from "../../db/open.ts";
import { boundClause, type Bound } from "../../hub/keyset.ts";

// The single choke point of the private mail index (HUB-2, D-H3, D-H4). It is
// the only module that names the mail_* tables, and every function takes the
// caller's `userId` first, so a query can never be unscoped. The caller passes
// the id of the session's user, never a value from the URL or the body.

export const MAX_SUBJECT = 200;

export type Direction = "in" | "out";
export type PartyRole = "from" | "to" | "cc";

export type MailRow = {
  emailId: string;
  threadId: string | null;
  receivedAt: number;
  direction: Direction;
  mailboxRole: string | null;
  subject: string;
  hasAttachment: boolean;
  senderVerified: boolean | null;
  /** Not yet seen in the mailbox; absent means read. */
  unread?: boolean;
  parties: { role: PartyRole; address: string }[];
};

export type MailSummary = Omit<MailRow, "parties">;

export type Correspondent = {
  address: string;
  messageCount: number;
  lastAt: number;
};

export type IndexState = { cursor: string | null; backfillPos: string | null };

/** The newest exchange with one counterpart address (HUB-7). */
export type ConversationAddress = {
  address: string;
  lastAt: number;
  lastEmailId: string;
  lastSubject: string;
  lastDirection: Direction;
  unreadCount: number;
};

/** A message whose invitation the intake handled (HUB-17). */
export type InvitationRow = {
  emailId: string;
  receivedAt: number;
  action: "inserted" | "updated" | "skipped";
  uid: string | null;
};

/** A message in which the intake found an appointment (HUB-17b). */
export type DetectedRow = {
  emailId: string;
  receivedAt: number;
  subject: string;
  action: "inserted" | "suggested";
  /** The `intake_log` row to undo: only an automatic insertion still undoable. */
  logId: number | null;
  /** Epoch ms of the appointment found in the text. */
  start: number;
};

export type ConversationMessage = MailSummary & { unread: boolean };

function requireUser(userId: number): number {
  if (!Number.isSafeInteger(userId) || userId <= 0) {
    throw new TypeError("mailScope needs a positive integer userId");
  }
  return userId;
}

const clip = (subject: string): string => subject.slice(0, MAX_SUBJECT);

type IndexRow = {
  email_id: string;
  thread_id: string | null;
  received_at: number;
  direction: Direction;
  mailbox_role: string | null;
  subject: string;
  has_attachment: number;
  sender_verified: number | null;
};

const summary = (r: IndexRow): MailSummary => ({
  emailId: r.email_id,
  threadId: r.thread_id,
  receivedAt: r.received_at,
  direction: r.direction,
  mailboxRole: r.mailbox_role,
  subject: r.subject,
  hasAttachment: r.has_attachment === 1,
  senderVerified: r.sender_verified === null ? null : r.sender_verified === 1,
});

const COLUMNS =
  "email_id, thread_id, received_at, direction, mailbox_role, subject, has_attachment, sender_verified";

export function mailScope(db: Db) {
  /** Recount the correspondents of one user for the given addresses. */
  const recount = (userId: number, addresses: Iterable<string>): void => {
    const count = db.prepare(
      `select count(distinct p.email_id) as n, max(m.received_at) as last_at
         from mail_party p join mail_index m using (user_id, email_id)
        where p.user_id = ? and p.address_norm = ?`,
    );
    const del = db.prepare(
      "delete from mail_correspondent where user_id = ? and address_norm = ?",
    );
    const put = db.prepare(
      `insert into mail_correspondent (user_id, address_norm, message_count, last_at)
       values (?, ?, ?, ?)
       on conflict (user_id, address_norm)
       do update set message_count = excluded.message_count, last_at = excluded.last_at`,
    );
    for (const address of addresses) {
      const r = count.get(userId, address) as {
        n: number;
        last_at: number | null;
      };
      if (r.n === 0 || r.last_at === null) del.run(userId, address);
      else put.run(userId, address, r.n, r.last_at);
    }
  };

  const partyAddresses = (userId: number, emailIds: string[]): Set<string> => {
    const out = new Set<string>();
    const q = db.prepare(
      "select address_norm from mail_party where user_id = ? and email_id = ?",
    );
    for (const id of emailIds) {
      for (const r of q.all(userId, id) as { address_norm: string }[]) {
        out.add(r.address_norm);
      }
    }
    return out;
  };

  return {
    /** Insert or replace messages (idempotent) and keep the counters in step. */
    upsertMessages(userId: number, rows: MailRow[]): void {
      requireUser(userId);
      db.transaction(() => {
        const touched = partyAddresses(
          userId,
          rows.map((r) => r.emailId),
        );
        const put = db.prepare(
          `insert into mail_index (user_id, ${COLUMNS}, unread)
           values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           on conflict (user_id, email_id) do update set
             thread_id = excluded.thread_id, received_at = excluded.received_at,
             direction = excluded.direction, mailbox_role = excluded.mailbox_role,
             subject = excluded.subject, has_attachment = excluded.has_attachment,
             sender_verified = excluded.sender_verified, unread = excluded.unread`,
        );
        const clear = db.prepare(
          "delete from mail_party where user_id = ? and email_id = ?",
        );
        const party = db.prepare(
          "insert or ignore into mail_party (user_id, email_id, role, address_norm) values (?, ?, ?, ?)",
        );
        for (const r of rows) {
          put.run(
            userId,
            r.emailId,
            r.threadId,
            r.receivedAt,
            r.direction,
            r.mailboxRole,
            clip(r.subject),
            r.hasAttachment ? 1 : 0,
            r.senderVerified === null ? null : r.senderVerified ? 1 : 0,
            r.unread ? 1 : 0,
          );
          clear.run(userId, r.emailId);
          for (const p of r.parties) {
            party.run(userId, r.emailId, p.role, p.address);
            touched.add(p.address);
          }
        }
        recount(userId, touched);
      })();
    },

    /** Drop messages (moved or deleted in the mailbox) and fix the counters. */
    deleteMessages(userId: number, emailIds: string[]): void {
      requireUser(userId);
      db.transaction(() => {
        const touched = partyAddresses(userId, emailIds);
        const del = db.prepare(
          "delete from mail_index where user_id = ? and email_id = ?",
        );
        for (const id of emailIds) del.run(userId, id);
        recount(userId, touched);
      })();
    },

    getMessage(userId: number, emailId: string): MailSummary | null {
      requireUser(userId);
      const r = db
        .prepare(
          `select ${COLUMNS} from mail_index where user_id = ? and email_id = ?`,
        )
        .get(userId, emailId) as IndexRow | undefined;
      return r ? summary(r) : null;
    },

    /**
     * The newest `limit` messages received at or after `since` (epoch ms),
     * with their folder role: what the reconcile verifies in the mailbox.
     */
    listSince(
      userId: number,
      since: number,
      limit: number,
    ): { emailId: string; mailboxRole: string | null; unread: boolean }[] {
      requireUser(userId);
      const rows = db
        .prepare(
          `select email_id, mailbox_role, unread from mail_index
            where user_id = ? and received_at >= ?
            order by received_at desc, email_id desc limit ?`,
        )
        .all(userId, since, Math.min(Math.max(limit, 1), 100_000)) as {
        email_id: string;
        mailbox_role: string | null;
        unread: number;
      }[];
      return rows.map((r) => ({
        emailId: r.email_id,
        mailboxRole: r.mailbox_role,
        unread: r.unread === 1,
      }));
    },

    /** A message moved to another folder: follow its role, and so its direction. */
    setRole(
      userId: number,
      emailId: string,
      role: string | null,
      direction: Direction,
    ): void {
      requireUser(userId);
      db.prepare(
        "update mail_index set mailbox_role = ?, direction = ? where user_id = ? and email_id = ?",
      ).run(role, direction, userId, emailId);
    },

    /**
     * Follow the read state of messages (reconcile, action route). Only an
     * incoming message can become unread; clearing applies to any row.
     */
    setUnread(userId: number, emailIds: string[], unread: boolean): void {
      requireUser(userId);
      if (emailIds.length === 0) return;
      const flag = unread ? 1 : 0;
      db.prepare(
        `update mail_index set unread = ?
          where user_id = ? and email_id in (select value from json_each(?))
            and (? = 0 or direction = 'in')`,
      ).run(flag, userId, JSON.stringify(emailIds), flag);
    },

    /** The caller's messages exchanged with an address, newest first. */
    listByAddress(
      userId: number,
      address: string,
      opts: { limit?: number; before?: number } = {},
    ): MailSummary[] {
      requireUser(userId);
      const limit = Math.min(Math.max(opts.limit ?? 30, 1), 200);
      const rows = db
        .prepare(
          `select ${COLUMNS} from mail_index m
            where m.user_id = ? and m.received_at < ?
              and exists (select 1 from mail_party p
                           where p.user_id = m.user_id and p.email_id = m.email_id
                             and p.address_norm = ?)
            order by m.received_at desc, m.email_id desc limit ?`,
        )
        .all(userId, opts.before ?? Number.MAX_SAFE_INTEGER, address, limit);
      return (rows as IndexRow[]).map(summary);
    },

    /**
     * The caller's messages with any of the addresses, newest first, for the
     * contact timeline (HUB-6). A message with several of the addresses comes
     * once. Metadata only; the keyset bound is on (received_at, email_id).
     */
    timelineByAddresses(
      userId: number,
      addresses: string[],
      bound: Bound | null,
      limit: number,
    ): MailSummary[] {
      requireUser(userId);
      if (addresses.length === 0) return [];
      const b = boundClause(bound, "m.received_at", "m.email_id");
      const rows = db
        .prepare(
          `select ${COLUMNS} from mail_index m
            where m.user_id = ? and ${b.sql}
              and exists (select 1 from mail_party p
                           where p.user_id = m.user_id and p.email_id = m.email_id
                             and p.address_norm in (select value from json_each(?)))
            order by m.received_at desc, m.email_id desc limit ?`,
        )
        .all(
          userId,
          ...b.params,
          JSON.stringify(addresses),
          Math.min(Math.max(limit, 1), 200),
        );
      return (rows as IndexRow[]).map(summary);
    },

    /**
     * How many of the caller's messages involve any of the addresses (company
     * hub). A message with several of the addresses counts once. Only the
     * caller's own index is read (D-H3).
     */
    countByAddresses(userId: number, addresses: string[]): number {
      requireUser(userId);
      if (addresses.length === 0) return 0;
      const row = db
        .prepare(
          `select count(*) as n from mail_index m
            where m.user_id = ?
              and exists (select 1 from mail_party p
                           where p.user_id = m.user_id and p.email_id = m.email_id
                             and p.address_norm in (select value from json_each(?)))`,
        )
        .get(userId, JSON.stringify(addresses)) as { n: number };
      return row.n;
    },

    /**
     * The caller's messages with any of the addresses that carried an
     * invitation the intake handled (HUB-17): `inserted` and `updated` are
     * shown with their automatic outcome, `skipped` stays answerable by hand.
     * One row per message; no subject, no body.
     */
    invitationsByAddresses(
      userId: number,
      addresses: string[],
      bound: Bound | null,
      limit: number,
    ): InvitationRow[] {
      requireUser(userId);
      if (addresses.length === 0) return [];
      const b = boundClause(bound, "m.received_at", "m.email_id");
      const rows = db
        .prepare(
          `select m.email_id, m.received_at, l.action, l.uid
             from mail_index m
             join intake_log l on l.user_id = m.user_id and l.kind = 'invitation'
                              and l.message_id = m.email_id
            where m.user_id = ? and ${b.sql}
              and l.action in ('inserted', 'updated', 'skipped')
              and exists (select 1 from mail_party p
                           where p.user_id = m.user_id and p.email_id = m.email_id
                             and p.address_norm in (select value from json_each(?)))
            order by m.received_at desc, m.email_id desc limit ?`,
        )
        .all(
          userId,
          ...b.params,
          JSON.stringify(addresses),
          Math.min(Math.max(limit, 1), 200),
        ) as {
        email_id: string;
        received_at: number;
        action: "inserted" | "updated" | "skipped";
        uid: string | null;
      }[];
      return rows.map((r) => ({
        emailId: r.email_id,
        receivedAt: r.received_at,
        action: r.action,
        uid: r.uid,
      }));
    },

    /**
     * The caller's messages exchanged with one of the addresses in which the
     * intake found an appointment (HUB-17b), newest first: an automatic
     * insertion (undoable while its row reads `auto`, kept once the user edited
     * the event) or a suggestion. Dismissed, skipped, failed and manually added
     * rows never come out. Both the mail row and the log row must be the
     * caller's own. Metadata only. Bound on (received_at, email_id).
     */
    detectedByAddresses(
      userId: number,
      addresses: string[],
      bound: Bound | null,
      limit: number,
    ): DetectedRow[] {
      requireUser(userId);
      if (addresses.length === 0) return [];
      const b = boundClause(bound, "m.received_at", "m.email_id");
      const rows = db
        .prepare(
          `select m.email_id, m.received_at, m.subject,
                  l.id as log_id, l.action, l.reason, l.start_at
             from mail_index m
             join intake_log l on l.user_id = m.user_id and l.kind = 'suggestion'
                              and l.message_id = m.email_id
            where m.user_id = ? and ${b.sql}
              and l.start_at is not null
              and ((l.action = 'inserted' and l.reason in ('auto', 'kept'))
                   or l.action = 'suggested')
              and exists (select 1 from mail_party p
                           where p.user_id = m.user_id and p.email_id = m.email_id
                             and p.address_norm in (select value from json_each(?)))
            order by m.received_at desc, m.email_id desc limit ?`,
        )
        .all(
          userId,
          ...b.params,
          JSON.stringify(addresses),
          Math.min(Math.max(limit, 1), 200),
        ) as {
        email_id: string;
        received_at: number;
        subject: string;
        log_id: number;
        action: "inserted" | "suggested";
        reason: string | null;
        start_at: number;
      }[];
      return rows.map((r) => ({
        emailId: r.email_id,
        receivedAt: r.received_at,
        subject: r.subject,
        action: r.action,
        logId: r.action === "inserted" && r.reason === "auto" ? r.log_id : null,
        start: r.start_at,
      }));
    },

    /**
     * One row per counterpart address of the caller (HUB-7): the sender of an
     * inbound mail, the To and Cc recipients of an outbound one. The caller's
     * own address and the other recipients of an inbound mail never count.
     * The unread count covers inbound rows only. Metadata only; mapping an address to a contact is done by the caller of
     * this function, from `contact_addresses`.
     */
    conversationAddresses(userId: number): ConversationAddress[] {
      requireUser(userId);
      const rows = db
        .prepare(
          `select address_norm, email_id, received_at, direction, subject, unread_total
             from (
               select s.address_norm, s.email_id, s.received_at, s.direction, s.subject,
                      sum(case when s.direction = 'in' then s.unread else 0 end) over w as unread_total,
                      row_number() over (w order by s.received_at desc, s.email_id desc) as rn
                 from (
                   select p.address_norm, m.email_id, m.received_at, m.direction,
                          m.subject, m.unread
                     from mail_index m
                     join mail_party p
                       on p.user_id = m.user_id and p.email_id = m.email_id
                    where m.user_id = ?
                      and ((m.direction = 'in' and p.role = 'from')
                        or (m.direction = 'out' and p.role in ('to', 'cc')))
                    group by p.address_norm, m.email_id
                 ) s
               window w as (partition by s.address_norm)
             )
            where rn = 1`,
        )
        .all(userId) as {
        address_norm: string;
        email_id: string;
        received_at: number;
        direction: Direction;
        subject: string;
        unread_total: number;
      }[];
      return rows.map((r) => ({
        address: r.address_norm,
        lastAt: r.received_at,
        lastEmailId: r.email_id,
        lastSubject: r.subject,
        lastDirection: r.direction,
        unreadCount: r.unread_total,
      }));
    },

    /**
     * The caller's messages of one conversation, newest first: the messages
     * where one of the addresses is the counterpart (same rule as
     * `conversationAddresses`). Keyset bound on (received_at, email_id).
     */
    conversationMessages(
      userId: number,
      addresses: string[],
      bound: Bound | null,
      limit: number,
    ): ConversationMessage[] {
      requireUser(userId);
      if (addresses.length === 0) return [];
      const b = boundClause(bound, "m.received_at", "m.email_id");
      const rows = db
        .prepare(
          `select ${COLUMNS}, unread from mail_index m
            where m.user_id = ? and ${b.sql}
              and exists (select 1 from mail_party p
                           where p.user_id = m.user_id and p.email_id = m.email_id
                             and p.address_norm in (select value from json_each(?))
                             and ((m.direction = 'in' and p.role = 'from')
                               or (m.direction = 'out' and p.role in ('to', 'cc'))))
            order by m.received_at desc, m.email_id desc limit ?`,
        )
        .all(
          userId,
          ...b.params,
          JSON.stringify(addresses),
          Math.min(Math.max(limit, 1), 200),
        ) as (IndexRow & { unread: number })[];
      return rows.map((r) => ({
        ...summary(r),
        unread: r.direction === "in" && r.unread === 1,
      }));
    },

    getCorrespondent(userId: number, address: string): Correspondent | null {
      requireUser(userId);
      const r = db
        .prepare(
          "select address_norm, message_count, last_at from mail_correspondent where user_id = ? and address_norm = ?",
        )
        .get(userId, address) as
        | { address_norm: string; message_count: number; last_at: number }
        | undefined;
      return r
        ? {
            address: r.address_norm,
            messageCount: r.message_count,
            lastAt: r.last_at,
          }
        : null;
    },

    listCorrespondents(userId: number, limit = 100): Correspondent[] {
      requireUser(userId);
      const rows = db
        .prepare(
          `select address_norm, message_count, last_at from mail_correspondent
            where user_id = ? order by last_at desc, address_norm limit ?`,
        )
        .all(userId, Math.min(Math.max(limit, 1), 1000)) as {
        address_norm: string;
        message_count: number;
        last_at: number;
      }[];
      return rows.map((r) => ({
        address: r.address_norm,
        messageCount: r.message_count,
        lastAt: r.last_at,
      }));
    },

    getState(userId: number): IndexState {
      requireUser(userId);
      const r = db
        .prepare(
          "select cursor, backfill_pos from mail_index_state where user_id = ?",
        )
        .get(userId) as
        { cursor: string | null; backfill_pos: string | null } | undefined;
      return {
        cursor: r?.cursor ?? null,
        backfillPos: r?.backfill_pos ?? null,
      };
    },

    setState(userId: number, state: IndexState, now = Date.now()): void {
      requireUser(userId);
      db.prepare(
        `insert into mail_index_state (user_id, cursor, backfill_pos, updated_at)
         values (?, ?, ?, ?)
         on conflict (user_id) do update set cursor = excluded.cursor,
           backfill_pos = excluded.backfill_pos, updated_at = excluded.updated_at`,
      ).run(userId, state.cursor, state.backfillPos, now);
    },

    /**
     * The distinct counterpart addresses (same rule as `conversationAddresses`)
     * of some of the caller's messages: what the SSE channel maps to contact
     * ids (HUB-13). An id the caller does not own yields nothing.
     */
    counterpartAddresses(userId: number, emailIds: string[]): string[] {
      requireUser(userId);
      if (emailIds.length === 0) return [];
      const rows = db
        .prepare(
          `select distinct p.address_norm as address_norm
             from mail_index m
             join mail_party p
               on p.user_id = m.user_id and p.email_id = m.email_id
            where m.user_id = ?
              and m.email_id in (select value from json_each(?))
              and ((m.direction = 'in' and p.role = 'from')
                or (m.direction = 'out' and p.role in ('to', 'cc')))`,
        )
        .all(userId, JSON.stringify(emailIds)) as { address_norm: string }[];
      return rows.map((r) => r.address_norm);
    },

    /** Remove everything the index holds for one user. */
    purgeUser(userId: number): void {
      requireUser(userId);
      db.transaction(() => {
        db.prepare("delete from mail_index where user_id = ?").run(userId);
        db.prepare("delete from mail_correspondent where user_id = ?").run(
          userId,
        );
        db.prepare("delete from mail_index_state where user_id = ?").run(
          userId,
        );
      })();
    },
  };
}

export type MailScope = ReturnType<typeof mailScope>;
