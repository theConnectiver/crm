import { afterEach } from "vitest";
import type { FastifyInstance } from "fastify";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import type { Db } from "../src/db/open.ts";
import type { DnsResolver } from "../src/net/dnsEgress.ts";
import { makeBareApp } from "./helpers.ts";
import {
  startFakeAdminServer,
  type FakeAdminServer,
} from "./fixtures/stalwart-admin-server.ts";

const SAME_ORIGIN = {
  origin: "http://localhost:80",
  "sec-fetch-site": "same-origin",
};

const open: { app: FastifyInstance; db: Db; fake: FakeAdminServer }[] = [];
afterEach(async () => {
  while (open.length) {
    const { app, db, fake } = open.pop()!;
    await app.close();
    db.close();
    await fake.close();
  }
});

/**
 * The real app wired to the fake Stalwart administration server, with a plain
 * user A, a plain user B and the super-admin, each holding a session.
 */
export async function makeAdminApp(extra: { dnsResolver?: DnsResolver } = {}) {
  const fake = await startFakeAdminServer();
  const { app, db } = await makeBareApp(
    { STALWART_INTERNAL_URL: fake.origin, STALWART_ADMIN_KEY: fake.key },
    { requestsPerMinute: 10_000, authFailuresPerMinute: 10_000 },
    extra,
  );
  open.push({ app, db, fake });
  const addUser = (n: string, role: "user" | "super-admin") => {
    const email = `${n}@example.test`;
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, ?, 0)",
    ).run(`acc-${n}`, email, role);
    const cookie = `${SESSION_COOKIE}=${app.sessions.create({ subject: `acc-${n}`, email })}`;
    return { email, headers: { cookie, ...SAME_ORIGIN } };
  };
  return {
    app,
    db,
    fake,
    a: addUser("a", "user"),
    b: addUser("b", "user"),
    root: addUser("root", "super-admin"),
  };
}
