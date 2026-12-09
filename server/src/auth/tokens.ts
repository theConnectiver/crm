import { createHash, randomBytes } from "node:crypto";
import type { Db } from "../db/open.ts";

export const TOKEN_PREFIX = "crm_";
export const TOKEN_SCOPES = ["read", "write"] as const;
export type TokenScope = (typeof TOKEN_SCOPES)[number];

/** Longest string worth hashing; real tokens are 47 characters. */
const MAX_TOKEN_LENGTH = 256;
/** `last_used_at` moves at most this often, so reads do not all write. */
const LAST_USED_GRANULARITY_MS = 60_000;

type Row = {
  id: number;
  name: string;
  scope: TokenScope;
  domains: string | null;
  created_at: number;
  last_used_at: number | null;
  revoked_at: number | null;
};

export type TokenInfo = {
  id: number;
  name: string;
  scope: TokenScope;
  /** Domains the key may reach; null means all of them. */
  domains: string[] | null;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
};

const iso = (ms: number | null) =>
  ms === null ? null : new Date(ms).toISOString();
const toInfo = (row: Row): TokenInfo => ({
  id: row.id,
  name: row.name,
  scope: row.scope,
  domains: row.domains === null ? null : (JSON.parse(row.domains) as string[]),
  created_at: iso(row.created_at)!,
  last_used_at: iso(row.last_used_at),
  revoked_at: iso(row.revoked_at),
});

// The token is 256 random bits, so a plain digest is enough (no salt or stretching).
const digest = (token: string) =>
  createHash("sha256").update(token).digest("hex");

export type TokenStore = ReturnType<typeof createTokenStore>;

export function createTokenStore(db: Db, now: () => number) {
  return {
    /** The only time the plaintext token exists outside the caller's hands. */
    create(
      name: string,
      scope: TokenScope,
      domains: readonly string[] | null = null,
      userId: number | null = null,
    ): TokenInfo & { token: string } {
      const token = TOKEN_PREFIX + randomBytes(32).toString("base64url");
      const row = db
        .prepare(
          `insert into api_tokens (name, scope, token_hash, created_at, domains, user_id)
           values (?, ?, ?, ?, ?, ?)
           returning id, name, scope, domains, created_at, last_used_at, revoked_at`,
        )
        .get(
          name,
          scope,
          digest(token),
          now(),
          domains === null ? null : JSON.stringify(domains),
          userId,
        ) as Row;
      return { ...toInfo(row), token };
    },

    list(): TokenInfo[] {
      const rows = db
        .prepare(
          "select id, name, scope, domains, created_at, last_used_at, revoked_at from api_tokens order by id",
        )
        .all() as Row[];
      return rows.map(toInfo);
    },

    /** Revoke is permanent. False when no such token exists. */
    revoke(id: number): boolean {
      db.prepare(
        "update api_tokens set revoked_at = ? where id = ? and revoked_at is null",
      ).run(now(), id);
      return (
        db.prepare("select 1 from api_tokens where id = ?").get(id) !==
        undefined
      );
    },

    /** The live token behind a presented secret, or undefined. */
    verify(
      token: string,
    ): { id: number; scope: TokenScope; domains: string[] | null } | undefined {
      if (token.length === 0 || token.length > MAX_TOKEN_LENGTH)
        return undefined;
      const row = db
        .prepare(
          "select id, scope, domains, last_used_at from api_tokens where token_hash = ? and revoked_at is null",
        )
        .get(digest(token)) as
        | {
            id: number;
            scope: TokenScope;
            domains: string | null;
            last_used_at: number | null;
          }
        | undefined;
      if (!row) return undefined;
      const t = now();
      if (
        row.last_used_at === null ||
        row.last_used_at < t - LAST_USED_GRANULARITY_MS
      ) {
        db.prepare("update api_tokens set last_used_at = ? where id = ?").run(
          t,
          row.id,
        );
      }
      return {
        id: row.id,
        scope: row.scope,
        domains:
          row.domains === null ? null : (JSON.parse(row.domains) as string[]),
      };
    },
  };
}
