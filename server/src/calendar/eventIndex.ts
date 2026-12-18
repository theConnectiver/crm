import type { Db } from "../db/open.ts";
import { boundClause, type Bound } from "../hub/keyset.ts";

// The single choke point of the private event index (HUB-5, D-H4). It is the
// only module that names the event_* tables, and every function takes the
// caller's `userId` first, so a query can never be unscoped. The caller passes
// the id of the session's user, never a value from the URL or the body.

export const MAX_TITLE = 200;

export type EventRow = {
  uid: string;
  jmapId: string | null;
  /** Epoch milliseconds. */
  start: number;
  end: number;
  title: string;
  /** Normalised organizer address, or "". */
  organizer: string;
  /** Event status; confirmed when absent. */
  status?: "confirmed" | "tentative";
  /** Normalised addresses of the people invited (the organizer included when listed). */
  attendees: string[];
};

export type EventSummary = Omit<EventRow, "attendees" | "jmapId">;

/**
 * An event of the contact timeline. Another user's event is reduced to its
 * dates and its owner: no title, no organizer, no uid.
 */
export type TimelineEvent = {
  /** Internal keyset key, never sent as is for another user's event. */
  key: string;
  mine: boolean;
  uid: string | null;
  start: number;
  end: number;
  title: string | null;
  /** Another user's event shows no status, like no title. */
  status: "confirmed" | "tentative" | null;
  ownerEmail: string;
  ownerId: number;
};

export type EventIndexState = {
  cursor: string | null;
  reconciledAt: number | null;
};

function requireUser(userId: number): number {
  if (!Number.isSafeInteger(userId) || userId <= 0) {
    throw new TypeError("eventScope needs a positive integer userId");
  }
  return userId;
}

type IndexRow = {
  uid: string;
  start_at: number;
  end_at: number;
  title: string;
  organizer: string;
  status: "confirmed" | "tentative";
};

const summary = (r: IndexRow): EventSummary => ({
  uid: r.uid,
  start: r.start_at,
  end: r.end_at,
  title: r.title,
  organizer: r.organizer,
});

export function eventScope(db: Db) {
  // Checked INSIDE each write transaction: a disable that purged the index
  // meanwhile must not be undone by a sync that read its user list earlier.
  const isEnabled = (userId: number): boolean =>
    db
      .prepare("select 1 from users where id = ? and disabled_at is null")
      .get(userId) !== undefined;

  const put = (userId: number, rows: EventRow[]): void => {
    const upsert = db.prepare(
      `insert into event_index (user_id, uid, jmap_id, start_at, end_at, title, organizer, status)
       values (?, ?, ?, ?, ?, ?, ?, ?)
       on conflict (user_id, uid) do update set
         jmap_id = coalesce(excluded.jmap_id, jmap_id), start_at = excluded.start_at,
         end_at = excluded.end_at, title = excluded.title,
         organizer = excluded.organizer, status = excluded.status`,
    );
    const clear = db.prepare(
      "delete from event_attendee where user_id = ? and uid = ?",
    );
    const attendee = db.prepare(
      "insert or ignore into event_attendee (user_id, uid, address_norm) values (?, ?, ?)",
    );
    for (const r of rows) {
      upsert.run(
        userId,
        r.uid,
        r.jmapId,
        r.start,
        r.end,
        r.title.slice(0, MAX_TITLE),
        r.organizer,
        r.status ?? "confirmed",
      );
      clear.run(userId, r.uid);
      for (const address of r.attendees) {
        if (address !== "") attendee.run(userId, r.uid, address);
      }
    }
  };

  return {
    /** Insert or replace events (idempotent by uid). */
    upsertEvents(userId: number, rows: EventRow[]): void {
      requireUser(userId);
      db.transaction(() => {
        if (isEnabled(userId)) put(userId, rows);
      })();
    },

    deleteByUid(userId: number, uids: string[]): void {
      requireUser(userId);
      const del = db.prepare(
        "delete from event_index where user_id = ? and uid = ?",
      );
      db.transaction(() => {
        if (!isEnabled(userId)) return;
        for (const uid of uids) del.run(userId, uid);
      })();
    },

    /** Drop events the calendar destroyed: the change feed names JMAP ids only. */
    deleteByJmapId(userId: number, jmapIds: string[]): void {
      requireUser(userId);
      const del = db.prepare(
        "delete from event_index where user_id = ? and jmap_id = ?",
      );
      db.transaction(() => {
        if (!isEnabled(userId)) return;
        for (const id of jmapIds) del.run(userId, id);
      })();
    },

    /** Replace everything the user has with `rows` and move the cursor, in one transaction. */
    replaceAll(
      userId: number,
      rows: EventRow[],
      cursor: string | null,
      now: number,
    ): void {
      requireUser(userId);
      db.transaction(() => {
        if (!isEnabled(userId)) return;
        db.prepare("delete from event_index where user_id = ?").run(userId);
        put(userId, rows);
        this.setState(userId, { cursor, reconciledAt: now }, now);
      })();
    },

    getEvent(userId: number, uid: string): EventSummary | null {
      requireUser(userId);
      const r = db
        .prepare(
          `select uid, start_at, end_at, title, organizer from event_index
            where user_id = ? and uid = ?`,
        )
        .get(userId, uid) as IndexRow | undefined;
      return r ? summary(r) : null;
    },

    /** The caller's events that involve an address, latest start first. */
    listByAddress(
      userId: number,
      address: string,
      opts: { limit?: number; endsAfter?: number } = {},
    ): EventSummary[] {
      requireUser(userId);
      const limit = Math.min(Math.max(opts.limit ?? 30, 1), 200);
      const rows = db
        .prepare(
          `select e.uid, e.start_at, e.end_at, e.title, e.organizer
             from event_index e
            where e.user_id = ? and e.end_at >= ?
              and exists (select 1 from event_attendee a
                           where a.user_id = e.user_id and a.uid = e.uid
                             and a.address_norm = ?)
            order by e.start_at desc, e.uid desc limit ?`,
        )
        .all(userId, opts.endsAfter ?? 0, address, limit) as IndexRow[];
      return rows.map(summary);
    },

    /**
     * Events of every enabled user's index that involve one of the addresses,
     * latest start first (HUB-6). The caller's own events carry their title;
     * the others are redacted here, and an event the caller also holds is
     * listed once, as the caller's. Bound on (start_at, "<user>:<uid>").
     */
    timelineByAddresses(
      userId: number,
      addresses: string[],
      bound: Bound | null,
      limit: number,
    ): TimelineEvent[] {
      requireUser(userId);
      if (addresses.length === 0) return [];
      const key = "(e.user_id || ':' || e.uid)";
      const b = boundClause(bound, "e.start_at", key);
      const rows = db
        .prepare(
          `select ${key} as key, e.user_id, e.uid, e.start_at, e.end_at, e.title, e.status, u.email
             from event_index e join users u on u.id = e.user_id
            where u.disabled_at is null and ${b.sql}
              and exists (select 1 from event_attendee a
                           where a.user_id = e.user_id and a.uid = e.uid
                             and a.address_norm in (select value from json_each(?)))
              and (e.user_id = ? or not exists
                    (select 1 from event_index x where x.user_id = ? and x.uid = e.uid))
            order by e.start_at desc, ${key} desc limit ?`,
        )
        .all(
          ...b.params,
          JSON.stringify(addresses),
          userId,
          userId,
          Math.min(Math.max(limit, 1), 200),
        ) as {
        key: string;
        user_id: number;
        uid: string;
        start_at: number;
        end_at: number;
        title: string;
        status: "confirmed" | "tentative";
        email: string;
      }[];
      return rows.map((r) => {
        const mine = r.user_id === userId;
        return {
          key: r.key,
          mine,
          uid: mine ? r.uid : null,
          start: r.start_at,
          end: r.end_at,
          title: mine ? r.title : null,
          status: mine ? r.status : null,
          ownerEmail: r.email,
          ownerId: r.user_id,
        };
      });
    },

    /** Uids of the user's events that end at or after `since` (the reconcile window). */
    uidsEndingAfter(userId: number, since: number): string[] {
      requireUser(userId);
      return (
        db
          .prepare(
            "select uid from event_index where user_id = ? and end_at >= ?",
          )
          .all(userId, since) as { uid: string }[]
      ).map((r) => r.uid);
    },

    getState(userId: number): EventIndexState {
      requireUser(userId);
      const r = db
        .prepare(
          "select cursor, reconciled_at from event_index_state where user_id = ?",
        )
        .get(userId) as
        { cursor: string | null; reconciled_at: number | null } | undefined;
      return {
        cursor: r?.cursor ?? null,
        reconciledAt: r?.reconciled_at ?? null,
      };
    },

    setState(userId: number, state: EventIndexState, now: number): void {
      requireUser(userId);
      db.transaction(() => {
        if (!isEnabled(userId)) return;
        db.prepare(
          `insert into event_index_state (user_id, cursor, reconciled_at, updated_at)
         values (?, ?, ?, ?)
         on conflict (user_id) do update set cursor = excluded.cursor,
           reconciled_at = excluded.reconciled_at, updated_at = excluded.updated_at`,
        ).run(userId, state.cursor, state.reconciledAt, now);
      })();
    },

    /** Remove everything the index holds for one user. */
    purgeUser(userId: number): void {
      requireUser(userId);
      db.transaction(() => {
        db.prepare("delete from event_index where user_id = ?").run(userId);
        db.prepare("delete from event_index_state where user_id = ?").run(
          userId,
        );
      })();
    },
  };
}

export type EventScope = ReturnType<typeof eventScope>;
