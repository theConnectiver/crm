import { createHash, randomBytes } from "node:crypto";
import type { Db } from "../db/open.ts";

/** Greppable prefix: the log masker hides anything that looks like a feed token. */
export const FEED_TOKEN_PREFIX = "ics_";
/** Matches a feed token wherever it appears in a log line. */
export const FEED_TOKEN_PATTERN = /(?:ics|bk)_[A-Za-z0-9_-]{20,}/g;

/** Longest string worth hashing; real tokens are 47 characters. */
const MAX_TOKEN_LENGTH = 256;
/** `last_used_at` moves at most this often, so feed reads do not all write. */
const LAST_USED_GRANULARITY_MS = 60_000;

// The token is 256 random bits, so a plain digest is enough (no salt or stretching).
const digest = (token: string) =>
  createHash("sha256").update(token).digest("hex");

export type FeedStatus = {
  active: boolean;
  createdAt: string | null;
  lastUsedAt: string | null;
};

const iso = (ms: number | null | undefined) =>
  ms === null || ms === undefined ? null : new Date(ms).toISOString();

export type FeedTokenStore = ReturnType<typeof createFeedTokenStore>;

/** Secret tokens of the ICS feed, hashed at rest. The guard's "ics-feed-token" policy reads them. */
export function createFeedTokenStore(db: Db, now: () => number) {
  return {
    /** Replaces the live token of the account. The plaintext is returned once. */
    create(accountId: string): { token: string; createdAt: string } {
      const token = FEED_TOKEN_PREFIX + randomBytes(32).toString("base64url");
      const t = now();
      db.transaction(() => {
        db.prepare(
          "update ics_feed_tokens set revoked_at = ? where account_id = ? and revoked_at is null",
        ).run(t, accountId);
        db.prepare(
          "insert into ics_feed_tokens (account_id, token_hash, created_at) values (?, ?, ?)",
        ).run(accountId, digest(token), t);
      })();
      return { token, createdAt: new Date(t).toISOString() };
    },

    status(accountId: string): FeedStatus {
      const row = db
        .prepare(
          "select created_at, last_used_at from ics_feed_tokens where account_id = ? and revoked_at is null",
        )
        .get(accountId) as
        { created_at: number; last_used_at: number | null } | undefined;
      return {
        active: row !== undefined,
        createdAt: iso(row?.created_at),
        lastUsedAt: iso(row?.last_used_at),
      };
    },

    /** Revoke the live token. Revoking with none is not an error. */
    revoke(accountId: string): void {
      db.prepare(
        "update ics_feed_tokens set revoked_at = ? where account_id = ? and revoked_at is null",
      ).run(now(), accountId);
    },

    /** The account behind a live token, or undefined (wrong or revoked). */
    verify(token: string): string | undefined {
      if (token.length === 0 || token.length > MAX_TOKEN_LENGTH)
        return undefined;
      const row = db
        .prepare(
          "select id, account_id, last_used_at from ics_feed_tokens where token_hash = ? and revoked_at is null",
        )
        .get(digest(token)) as
        | { id: number; account_id: string; last_used_at: number | null }
        | undefined;
      if (!row) return undefined;
      const t = now();
      if (
        row.last_used_at === null ||
        row.last_used_at < t - LAST_USED_GRANULARITY_MS
      ) {
        db.prepare(
          "update ics_feed_tokens set last_used_at = ? where id = ?",
        ).run(t, row.id);
      }
      return row.account_id;
    },
  };
}
