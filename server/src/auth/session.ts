import { createHmac } from "node:crypto";
import type { Db } from "../db/open.ts";
import { randomToken } from "./oidc.ts";

export const SESSION_COOKIE = "__Host-crm_session";
export const FLOW_COOKIE = "__Host-crm_login";
const FLOW_TTL_MS = 10 * 60_000;

export type Session = { subject: string; email: string };

export function readCookie(header: string | undefined, name: string) {
  for (const part of (header ?? "").split(";")) {
    const index = part.indexOf("=");
    if (index > 0 && part.slice(0, index).trim() === name) {
      return part.slice(index + 1).trim();
    }
  }
  return undefined;
}

/** `__Host-` cookies: Secure, Path=/, no Domain. Strict for sessions. */
export function setCookie(
  name: string,
  value: string,
  sameSite: "Strict" | "Lax",
  maxAgeSeconds: number,
): string {
  return `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=${sameSite}; Max-Age=${maxAgeSeconds}`;
}

export const clearCookie = (name: string, sameSite: "Strict" | "Lax") =>
  setCookie(name, "", sameSite, 0);

export type SessionStore = ReturnType<typeof createSessionStore>;

export function createSessionStore(opts: {
  db: Db;
  secret: string;
  idleMs: number;
  maxMs: number;
  now: () => number;
}) {
  const { db, idleMs, maxMs, now } = opts;
  // Keyed digest: a database copy alone cannot forge a cookie.
  const digest = (value: string) =>
    createHmac("sha256", opts.secret).update(value).digest("hex");

  return {
    idleSeconds: Math.floor(idleMs / 1000),
    flowTtlSeconds: FLOW_TTL_MS / 1000,

    saveFlow(state: string, nonce: string, codeVerifier: string) {
      db.prepare("delete from oidc_flows where created_at < ?").run(
        now() - FLOW_TTL_MS,
      );
      db.prepare(
        "insert into oidc_flows (state_hash, nonce, code_verifier, created_at) values (?, ?, ?, ?)",
      ).run(digest(state), nonce, codeVerifier, now());
    },

    /** Single use: the row is gone after the first call, valid or not. */
    takeFlow(state: string) {
      const row = db
        .prepare(
          "delete from oidc_flows where state_hash = ? returning nonce, code_verifier, created_at",
        )
        .get(digest(state)) as
        | { nonce: string; code_verifier: string; created_at: number }
        | undefined;
      if (!row || row.created_at < now() - FLOW_TTL_MS) return undefined;
      return { nonce: row.nonce, codeVerifier: row.code_verifier };
    },

    /** `onePerUser`: signing in again ends the user's previous session. */
    create(identity: Session, options: { onePerUser?: boolean } = {}): string {
      db.prepare(
        "delete from sessions where last_seen_at < ? or created_at < ?",
      ).run(now() - idleMs, now() - maxMs);
      if (options.onePerUser) {
        db.prepare("delete from sessions where subject = ?").run(
          identity.subject,
        );
      }
      const token = randomToken();
      db.prepare(
        "insert into sessions (id_hash, subject, email, created_at, last_seen_at) values (?, ?, ?, ?, ?)",
      ).run(digest(token), identity.subject, identity.email, now(), now());
      return token;
    },

    /** Returns the session and slides the idle window, or undefined. */
    touch(token: string | undefined): Session | undefined {
      if (!token) return undefined;
      const id = digest(token);
      const row = db
        .prepare(
          "select subject, email, created_at, last_seen_at from sessions where id_hash = ?",
        )
        .get(id) as
        | {
            subject: string;
            email: string;
            created_at: number;
            last_seen_at: number;
          }
        | undefined;
      if (!row) return undefined;
      if (row.last_seen_at < now() - idleMs || row.created_at < now() - maxMs) {
        db.prepare("delete from sessions where id_hash = ?").run(id);
        return undefined;
      }
      db.prepare("update sessions set last_seen_at = ? where id_hash = ?").run(
        now(),
        id,
      );
      return { subject: row.subject, email: row.email };
    },

    destroy(token: string | undefined) {
      if (token) {
        db.prepare("delete from sessions where id_hash = ?").run(digest(token));
      }
    },
  };
}
