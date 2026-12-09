import { createHash, randomBytes } from "node:crypto";
import type { Db } from "../db/open.ts";

/** Greppable prefix: the log masker hides anything that looks like a booking token. */
export const BOOKING_TOKEN_PREFIX = "bk_";
const MAX_TOKEN_LENGTH = 256;

// 256 random bits: a plain digest is enough (no salt or stretching).
const digest = (token: string) =>
  createHash("sha256").update(token).digest("hex");

export type BookingLink = {
  id: number;
  accountId: string;
  title: string;
  durationMinutes: number;
  createdAt: string;
};

type Row = {
  id: number;
  account_id: string;
  title: string;
  duration_minutes: number;
  created_at: number;
};
const toLink = (row: Row): BookingLink => ({
  id: row.id,
  accountId: row.account_id,
  title: row.title,
  durationMinutes: row.duration_minutes,
  createdAt: new Date(row.created_at).toISOString(),
});

export type BookingTokenStore = ReturnType<typeof createBookingTokenStore>;

/** Secret tokens of the public booking links, hashed at rest. */
export function createBookingTokenStore(db: Db, now: () => number) {
  const live = "revoked_at is null";
  return {
    /** Replaces the live link of the account. The plaintext token is returned once. */
    create(
      accountId: string,
      settings: { title: string; durationMinutes: number },
    ): { token: string; link: BookingLink } {
      const token =
        BOOKING_TOKEN_PREFIX + randomBytes(32).toString("base64url");
      const t = now();
      const id = db.transaction(() => {
        db.prepare(
          `update booking_links set revoked_at = ? where account_id = ? and ${live}`,
        ).run(t, accountId);
        return db
          .prepare(
            `insert into booking_links
             (account_id, token_hash, title, duration_minutes, created_at)
           values (?, ?, ?, ?, ?)`,
          )
          .run(
            accountId,
            digest(token),
            settings.title,
            settings.durationMinutes,
            t,
          ).lastInsertRowid as number;
      })();
      return {
        token,
        link: {
          id,
          accountId,
          title: settings.title,
          durationMinutes: settings.durationMinutes,
          createdAt: new Date(t).toISOString(),
        },
      };
    },

    status(accountId: string): BookingLink | undefined {
      const row = db
        .prepare(
          `select id, account_id, title, duration_minutes, created_at
           from booking_links where account_id = ? and ${live}`,
        )
        .get(accountId) as Row | undefined;
      return row && toLink(row);
    },

    /** Revoke the live link. Revoking with none is not an error. */
    revoke(accountId: string): void {
      db.prepare(
        `update booking_links set revoked_at = ? where account_id = ? and ${live}`,
      ).run(now(), accountId);
    },

    /** The link behind a live token, or undefined (wrong or revoked). */
    verify(token: string): BookingLink | undefined {
      if (token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
        return undefined;
      }
      const row = db
        .prepare(
          `select id, account_id, title, duration_minutes, created_at
           from booking_links where token_hash = ? and ${live}`,
        )
        .get(digest(token)) as Row | undefined;
      return row && toLink(row);
    },
  };
}
