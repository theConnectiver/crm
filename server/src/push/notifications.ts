// Notification center store (CAL-5). Every query is scoped by user_id taken
// from the session, so a user can never read or mark another user's items.

import type { Db } from "../db/open.ts";
import type { PushPayload } from "./sender.ts";

export const NOTIFICATION_KINDS = [
  "approval",
  "reminder",
  "mail",
  "other",
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export type Notification = {
  id: number;
  kind: NotificationKind;
  title: string;
  body: string;
  url: string;
  createdAt: string;
  read: boolean;
};

const KEEP_PER_USER = 200;

/** The kind follows the push tag the triggers already set. */
export function kindOfTag(tag: string | undefined): NotificationKind {
  if (tag === undefined) return "other";
  if (tag.startsWith("approval-")) return "approval";
  if (tag === "mail") return "mail";
  if (
    tag.startsWith("reminder-") ||
    tag.startsWith("invitation-") ||
    tag === "overdue-digest"
  ) {
    return "reminder";
  }
  return "other";
}

type Row = {
  id: number;
  kind: NotificationKind;
  title: string;
  body: string;
  url: string;
  created_at: number;
  read_at: number | null;
};

const toItem = (r: Row): Notification => ({
  id: r.id,
  kind: r.kind,
  title: r.title,
  body: r.body,
  url: r.url,
  createdAt: new Date(r.created_at).toISOString(),
  read: r.read_at !== null,
});

export function createNotificationStore(db: Db, now: () => number) {
  return {
    record(userId: number, payload: PushPayload): void {
      if (payload.tag === "test") return;
      db.prepare(
        `insert into notifications (user_id, kind, title, body, url, created_at)
         values (?, ?, ?, ?, ?, ?)`,
      ).run(
        userId,
        kindOfTag(payload.tag),
        payload.title,
        payload.body,
        payload.url,
        now(),
      );
      db.prepare(
        `delete from notifications where user_id = ? and id not in (
           select id from notifications where user_id = ? order by id desc limit ?)`,
      ).run(userId, userId, KEEP_PER_USER);
    },
    list(
      userId: number,
      limit: number,
    ): { items: Notification[]; unread: number } {
      const rows = db
        .prepare(
          `select id, kind, title, body, url, created_at, read_at
             from notifications where user_id = ? order by id desc limit ?`,
        )
        .all(userId, limit) as Row[];
      const unread = (
        db
          .prepare(
            "select count(*) as n from notifications where user_id = ? and read_at is null",
          )
          .get(userId) as { n: number }
      ).n;
      return { items: rows.map(toItem), unread };
    },
    markRead(userId: number, id: number): boolean {
      const res = db
        .prepare(
          "update notifications set read_at = coalesce(read_at, ?) where id = ? and user_id = ?",
        )
        .run(now(), id, userId);
      return res.changes > 0;
    },
    markAllRead(userId: number): void {
      db.prepare(
        "update notifications set read_at = ? where user_id = ? and read_at is null",
      ).run(now(), userId);
    },
  };
}
export type NotificationStore = ReturnType<typeof createNotificationStore>;
