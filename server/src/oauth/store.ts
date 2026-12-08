import { createHash, randomBytes } from "node:crypto";
import { writeAudit } from "../audit.ts";
import type { Db } from "../db/open.ts";
import { safeEqual } from "../auth/secrets.ts";
import { narrows } from "./resource.ts";
import { formatScopes, type OAuthScope } from "./scopes.ts";

export const ACCESS_PREFIX = "oat_";
export const REFRESH_PREFIX = "ort_";
const CODE_PREFIX = "oac_";
export const ACCESS_TTL_MS = 15 * 60_000;
export const REFRESH_TTL_MS = 30 * 24 * 3_600_000;
export const CODE_TTL_MS = 60_000;
export const MAX_CLIENTS = 2000;
export const UNUSED_CLIENT_TTL_MS = 24 * 60 * 60 * 1000;
/** Longest string worth hashing; real tokens are about 47 characters. */
const MAX_SECRET_LENGTH = 256;
const LAST_USED_GRANULARITY_MS = 60_000;

// Secrets are 256 random bits: a plain digest is enough (no salt or stretching).
const digest = (secret: string) =>
  createHash("sha256").update(secret).digest("hex");
const secret = (prefix: string) =>
  prefix + randomBytes(32).toString("base64url");

/** PKCE S256: base64url(sha256(verifier)). */
export const pkceChallenge = (verifier: string) =>
  createHash("sha256").update(verifier).digest("base64url");

export type OAuthClient = {
  clientId: string;
  clientName: string;
  redirectUris: string[];
};

/** What the guard learns from a live access token. */
export type AccessPrincipal = {
  tokenId: number;
  grantId: number;
  clientId: string;
  userId: number;
  email: string;
  accountId: string;
  role: "super-admin" | "user";
  scopes: OAuthScope[];
  /** Audience the token is bound to; null on grants that predate resource binding. */
  resource: string | null;
};

export type TokenSet = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  scope: string;
};

export type OAuthFailure =
  "invalid_grant" | "invalid_request" | "invalid_scope" | "invalid_target";

export type OAuthStore = ReturnType<typeof createOAuthStore>;

type GrantRow = {
  id: number;
  user_id: number;
  client_id: string;
  scopes: string;
  resource: string | null;
  revoked_at: number | null;
};

export function createOAuthStore(db: Db, now: () => number) {
  const emailOf = (userId: number) =>
    (
      db.prepare("select email from users where id = ?").get(userId) as
        { email: string } | undefined
    )?.email ?? String(userId);

  function audit(
    action: "create" | "update",
    entity: "oauth_grants" | "oauth_tokens",
    recordId: number,
    actor: string,
    detail: Record<string, unknown>,
    cause?: string,
  ) {
    writeAudit(db, { actor, action, entity, recordId, cause, after: detail });
  }

  function revokeGrant(grantId: number, cause: string, actor: string) {
    const changed = db
      .prepare(
        "update oauth_grants set revoked_at = ? where id = ? and revoked_at is null",
      )
      .run(now(), grantId).changes;
    if (changed > 0) audit("update", "oauth_grants", grantId, actor, {}, cause);
  }

  /** Insert one access + one refresh token under a grant. */
  function issueTokens(
    grant: GrantRow,
    via: "code" | "refresh",
    scopes: string,
    resource: string | null,
  ): TokenSet {
    const t = now();
    const accessToken = secret(ACCESS_PREFIX);
    const refreshToken = secret(REFRESH_PREFIX);
    const insert = db.prepare(
      `insert into oauth_tokens (grant_id, kind, token_hash, created_at, expires_at, scopes, resource)
       values (?, ?, ?, ?, ?, ?, ?)`,
    );
    const actor = `oauth:${grant.client_id}:${emailOf(grant.user_id)}`;
    for (const [kind, value, ttl] of [
      ["access", accessToken, ACCESS_TTL_MS],
      ["refresh", refreshToken, REFRESH_TTL_MS],
    ] as const) {
      const id = Number(
        insert.run(grant.id, kind, digest(value), t, t + ttl, scopes, resource)
          .lastInsertRowid,
      );
      audit("create", "oauth_tokens", id, actor, {
        grant_id: grant.id,
        kind,
        via,
        scopes,
        resource,
      });
    }
    return {
      accessToken,
      refreshToken,
      expiresIn: ACCESS_TTL_MS / 1000,
      scope: scopes,
    };
  }

  return {
    registerClient(input: {
      clientName: string;
      redirectUris: string[];
    }): OAuthClient | undefined {
      // Clients nobody ever authorized are dropped after a day, so a flood of
      // registrations cannot fill the cap for good.
      db.prepare(
        `delete from oauth_clients
          where created_at < ?
            and not exists (select 1 from oauth_grants g where g.client_id = oauth_clients.client_id)`,
      ).run(now() - UNUSED_CLIENT_TTL_MS);
      const { n } = db
        .prepare("select count(*) as n from oauth_clients")
        .get() as { n: number };
      if (n >= MAX_CLIENTS) return undefined;
      const clientId = randomBytes(16).toString("hex");
      db.prepare(
        "insert into oauth_clients (client_id, client_name, redirect_uris, created_at) values (?, ?, ?, ?)",
      ).run(
        clientId,
        input.clientName,
        JSON.stringify(input.redirectUris),
        now(),
      );
      return { clientId, ...input };
    },

    getClient(clientId: string): OAuthClient | undefined {
      const row = db
        .prepare(
          "select client_id, client_name, redirect_uris from oauth_clients where client_id = ?",
        )
        .get(clientId) as
        | { client_id: string; client_name: string; redirect_uris: string }
        | undefined;
      return (
        row && {
          clientId: row.client_id,
          clientName: row.client_name,
          redirectUris: JSON.parse(row.redirect_uris) as string[],
        }
      );
    },

    /** The user consented: record the grant and issue a one-time code. */
    createGrantWithCode(input: {
      userId: number;
      clientId: string;
      scopes: readonly OAuthScope[];
      resource: string | null;
      codeChallenge: string;
      redirectUri: string;
      actor: string;
    }): string {
      return db.transaction(() => {
        const scopes = formatScopes(input.scopes);
        const grantId = Number(
          db
            .prepare(
              `insert into oauth_grants (user_id, client_id, scopes, resource, created_at)
               values (?, ?, ?, ?, ?)`,
            )
            .run(input.userId, input.clientId, scopes, input.resource, now())
            .lastInsertRowid,
        );
        audit("create", "oauth_grants", grantId, input.actor, {
          client_id: input.clientId,
          user_id: input.userId,
          scopes,
          resource: input.resource,
        });
        const code = secret(CODE_PREFIX);
        db.prepare(
          `insert into oauth_codes (code_hash, grant_id, code_challenge, redirect_uri, expires_at)
           values (?, ?, ?, ?, ?)`,
        ).run(
          digest(code),
          grantId,
          input.codeChallenge,
          input.redirectUri,
          now() + CODE_TTL_MS,
        );
        return code;
      })();
    },

    /** authorization_code grant. A code is single use; a replay revokes its grant. */
    exchangeCode(input: {
      code: string;
      clientId: string;
      redirectUri: string;
      codeVerifier: string;
    }): TokenSet | OAuthFailure {
      if (input.code.length > MAX_SECRET_LENGTH) return "invalid_grant";
      return db.transaction((): TokenSet | OAuthFailure => {
        const row = db
          .prepare(
            `select c.code_hash, c.code_challenge, c.redirect_uri, c.expires_at, c.used_at,
                    g.id, g.user_id, g.client_id, g.scopes, g.resource, g.revoked_at,
                    u.disabled_at
               from oauth_codes c
               join oauth_grants g on g.id = c.grant_id
               join users u on u.id = g.user_id
              where c.code_hash = ?`,
          )
          .get(digest(input.code)) as
          | (GrantRow & {
              code_hash: string;
              code_challenge: string;
              redirect_uri: string;
              expires_at: number;
              used_at: number | null;
              token_scopes: string | null;
              disabled_at: number | null;
            })
          | undefined;
        if (!row) return "invalid_grant";
        if (row.used_at !== null) {
          revokeGrant(row.id, "code_reuse", `oauth:${row.client_id}`);
          return "invalid_grant";
        }
        // The code is spent by any attempt, so a wrong verifier cannot be retried.
        const spent = db
          .prepare(
            "update oauth_codes set used_at = ? where code_hash = ? and used_at is null",
          )
          .run(now(), row.code_hash).changes;
        if (spent !== 1) return "invalid_grant";
        if (
          row.revoked_at !== null ||
          row.disabled_at !== null ||
          row.expires_at <= now() ||
          row.client_id !== input.clientId ||
          row.redirect_uri !== input.redirectUri ||
          !safeEqual(pkceChallenge(input.codeVerifier), row.code_challenge)
        ) {
          return "invalid_grant";
        }
        return issueTokens(row, "code", row.scopes, row.resource);
      })();
    },

    /** refresh_token grant with rotation. Replaying a spent token revokes the whole grant. */
    refresh(input: {
      token: string;
      clientId: string;
      scopes?: readonly OAuthScope[];
      /** Already normalized and known to be ours; may only narrow. */
      resource?: string;
      origin: string;
    }): TokenSet | OAuthFailure {
      if (!input.token.startsWith(REFRESH_PREFIX)) return "invalid_grant";
      if (input.token.length > MAX_SECRET_LENGTH) return "invalid_grant";
      return db.transaction((): TokenSet | OAuthFailure => {
        const row = db
          .prepare(
            `select t.id as token_id, t.expires_at, t.used_at, t.scopes as token_scopes, t.resource as token_resource,
                    g.id, g.user_id, g.client_id, g.scopes, g.resource, g.revoked_at,
                    u.disabled_at
               from oauth_tokens t
               join oauth_grants g on g.id = t.grant_id
               join users u on u.id = g.user_id
              where t.token_hash = ? and t.kind = 'refresh'`,
          )
          .get(digest(input.token)) as
          | (GrantRow & {
              token_id: number;
              expires_at: number;
              used_at: number | null;
              token_scopes: string | null;
              token_resource: string | null;
              disabled_at: number | null;
            })
          | undefined;
        if (!row || row.client_id !== input.clientId) return "invalid_grant";
        if (row.revoked_at !== null) return "invalid_grant";
        if (row.used_at !== null) {
          revokeGrant(row.id, "refresh_reuse", `oauth:${row.client_id}`);
          return "invalid_grant";
        }
        if (row.expires_at <= now() || row.disabled_at !== null) {
          return "invalid_grant";
        }
        // A narrowed token stays narrowed on the next rotation unless it asks again.
        let scopes = row.token_scopes ?? row.scopes;
        if (input.scopes && input.scopes.length > 0) {
          const granted = row.scopes.split(" ");
          if (!input.scopes.every((s) => granted.includes(s))) {
            return "invalid_scope";
          }
          scopes = formatScopes(input.scopes);
        }
        // The audience stays, or narrows when asked; it never widens.
        let resource = row.token_resource ?? row.resource;
        if (input.resource !== undefined) {
          if (!narrows(input.resource, resource, input.origin)) {
            return "invalid_target";
          }
          resource = input.resource;
        }
        const spent = db
          .prepare(
            "update oauth_tokens set used_at = ? where id = ? and used_at is null",
          )
          .run(now(), row.token_id).changes;
        if (spent !== 1) return "invalid_grant";
        // The previous access token of this grant dies with the rotation.
        db.prepare(
          "update oauth_tokens set expires_at = ? where grant_id = ? and kind = 'access' and expires_at > ?",
        ).run(now(), row.id, now());
        return issueTokens(row, "refresh", scopes, resource);
      })();
    },

    /** The resource an unspent code was issued for (null: none or unknown code). */
    codeResource(code: string): string | null {
      if (code.length > MAX_SECRET_LENGTH) return null;
      const row = db
        .prepare(
          `select g.resource from oauth_codes c join oauth_grants g on g.id = c.grant_id
            where c.code_hash = ?`,
        )
        .get(digest(code)) as { resource: string | null } | undefined;
      return row?.resource ?? null;
    },

    /** The live access token behind a presented secret, or undefined. */
    verifyAccess(token: string): AccessPrincipal | undefined {
      if (!token.startsWith(ACCESS_PREFIX) || token.length > MAX_SECRET_LENGTH)
        return undefined;
      const t = now();
      const row = db
        .prepare(
          `select k.id as token_id, k.last_used_at, g.id as grant_id, g.client_id,
                  coalesce(k.scopes, g.scopes) as scopes,
                  coalesce(k.resource, g.resource) as resource,
                  u.id as user_id, u.email, u.stalwart_account_id, u.role
             from oauth_tokens k
             join oauth_grants g on g.id = k.grant_id
             join users u on u.id = g.user_id
            where k.token_hash = ? and k.kind = 'access' and k.expires_at > ?
              and g.revoked_at is null and u.disabled_at is null`,
        )
        .get(digest(token), t) as
        | {
            token_id: number;
            last_used_at: number | null;
            grant_id: number;
            client_id: string;
            scopes: string;
            resource: string | null;
            user_id: number;
            email: string;
            stalwart_account_id: string;
            role: "super-admin" | "user";
          }
        | undefined;
      if (!row) return undefined;
      if (
        row.last_used_at === null ||
        row.last_used_at < t - LAST_USED_GRANULARITY_MS
      ) {
        db.prepare("update oauth_tokens set last_used_at = ? where id = ?").run(
          t,
          row.token_id,
        );
      }
      return {
        tokenId: row.token_id,
        grantId: row.grant_id,
        clientId: row.client_id,
        userId: row.user_id,
        email: row.email,
        accountId: row.stalwart_account_id,
        role: row.role,
        scopes: row.scopes.split(" ") as OAuthScope[],
        resource: row.resource,
      };
    },

    /**
     * RFC 7009: revoke the grant behind an access or refresh token of this
     * client. Unknown tokens are not an error. Returns true when a grant ended.
     */
    revokeByToken(token: string, clientId: string): boolean {
      if (token.length === 0 || token.length > MAX_SECRET_LENGTH) return false;
      return db.transaction(() => {
        const row = db
          .prepare(
            `select g.id, g.client_id, g.revoked_at from oauth_tokens t
               join oauth_grants g on g.id = t.grant_id where t.token_hash = ?`,
          )
          .get(digest(token)) as
          | { id: number; client_id: string; revoked_at: number | null }
          | undefined;
        if (!row || row.client_id !== clientId || row.revoked_at !== null)
          return false;
        revokeGrant(row.id, "revoked", `oauth:${clientId}`);
        return true;
      })();
    },
  };
}
