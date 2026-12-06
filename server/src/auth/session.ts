import { createHmac } from "node:crypto";
import type { Db } from "../db/open.ts";
import { randomToken } from "./secrets.ts";

export const SESSION_COOKIE = "__Host-crm_session";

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

/** Hex characters of a session's public id (96 bits). */
export const PUBLIC_ID_LENGTH = 24;

/** Live sessions allowed per user (phone, computer, tablet...); signing in past it ends the oldest. */
export const MAX_SESSIONS_PER_USER = 10;

/** Characters of a user agent kept with a session (a header is client-controlled). */
export const MAX_USER_AGENT_LENGTH = 300;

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
    /**
     * `maxPerUser`: keeps at most that many sessions for the user; the oldest ones are closed to make room.
     * `userAgent`: the browser's `User-Agent` header, kept (cut to MAX_USER_AGENT_LENGTH) to name the device.
     */
    create(
      identity: Session,
      options: { maxPerUser?: number; userAgent?: string } = {},
    ): string {
      db.prepare(
        "delete from sessions where last_seen_at < ? or created_at < ?",
      ).run(now() - idleMs, now() - maxMs);
      if (options.maxPerUser !== undefined) {
        db.prepare(
          `delete from sessions where id_hash in (
             select id_hash from sessions where subject = ?
             order by created_at desc, rowid desc limit -1 offset ?)`,
        ).run(identity.subject, Math.max(options.maxPerUser - 1, 0));
      }
      const token = randomToken();
      db.prepare(
        "insert into sessions (id_hash, subject, email, created_at, last_seen_at, user_agent) values (?, ?, ?, ?, ?, ?)",
      ).run(
        digest(token),
        identity.subject,
        identity.email,
        now(),
        now(),
        options.userAgent?.slice(0, MAX_USER_AGENT_LENGTH) ?? null,
      );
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

    /**
     * The public name of a session: a prefix of its stored digest. It is not
     * enough to forge a cookie (the digest is keyed and one-way) and is what
     * the settings screen lists and revokes by.
     */
    publicId(token: string | undefined): string | undefined {
      return token ? digest(token).slice(0, PUBLIC_ID_LENGTH) : undefined;
    },

    /** The live sessions of one user, newest activity first; `current` marks the caller's own. */
    listFor(subject: string, currentToken: string | undefined) {
      const current = this.publicId(currentToken);
      const rows = db
        .prepare(
          `select substr(id_hash, 1, ${PUBLIC_ID_LENGTH}) as id, created_at, last_seen_at, user_agent
           from sessions where subject = ? and last_seen_at >= ? and created_at >= ?
           order by last_seen_at desc`,
        )
        .all(subject, now() - idleMs, now() - maxMs) as {
        id: string;
        created_at: number;
        last_seen_at: number;
        user_agent: string | null;
      }[];
      return rows.map((row) => ({
        id: row.id,
        createdAt: row.created_at,
        lastSeenAt: row.last_seen_at,
        current: row.id === current,
        userAgent: row.user_agent,
      }));
    },

    /** End one session of this user by its public id; false when it is not theirs or not there. */
    revokeFor(subject: string, publicId: string): boolean {
      return (
        db
          .prepare(
            `delete from sessions where subject = ? and substr(id_hash, 1, ${PUBLIC_ID_LENGTH}) = ?`,
          )
          .run(subject, publicId).changes > 0
      );
    },

    destroy(token: string | undefined) {
      if (token) {
        db.prepare("delete from sessions where id_hash = ?").run(digest(token));
      }
    },
  };
}
