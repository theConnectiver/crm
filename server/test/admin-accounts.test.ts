import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.ts";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase, type Db } from "../src/db/open.ts";
import {
  startFakeAdminServer,
  type FakeAdminServer,
} from "./fixtures/stalwart-admin-server.ts";
import { roleFor } from "../src/admin/accountsCore.ts";
import { eventScope } from "../src/calendar/eventIndex.ts";
import { mailScope } from "../src/mail/index/mailScope.ts";
import { testConfig } from "./helpers.ts";

const SAME_ORIGIN = {
  origin: "http://localhost:80",
  "sec-fetch-site": "same-origin",
};
const ROOT_EMAIL = "admin@cosmohpi.com";
const PASSWORD = "Initial-Pass-9f3k!Zq2";
const NEW_PASSWORD = "Reset-Pass-7w1m!Xy8";

const open: { app: FastifyInstance; db: Db; fake: FakeAdminServer }[] = [];
afterEach(async () => {
  while (open.length) {
    const { app, db, fake } = open.pop()!;
    await app.close();
    db.close();
    await fake.close();
  }
});

const account = (id: string, name: string, extra: object = {}) => ({
  id,
  "@type": "User",
  name,
  emailAddress: `${name}@mail.theconnective.fr`,
  domainId: "b",
  description: null,
  createdAt: "2026-11-29T10:00:00Z",
  credentials: {},
  quotas: {},
  usedDiskQuota: 0,
  ...extra,
});

async function setup() {
  const fake = await startFakeAdminServer();
  const logs: string[] = [];
  const config = testConfig({
    STALWART_INTERNAL_URL: fake.origin,
    STALWART_ADMIN_KEY: fake.key,
    SUPER_ADMIN_EMAIL: ROOT_EMAIL,
    SUPER_ADMIN_ACCOUNT_ID: "g",
  });
  const db = openDatabase(config.databasePath);
  migrate(db);
  const app = await buildApp({
    config,
    db,
    logSink: (line) => logs.push(line),
    rateLimits: { requestsPerMinute: 10_000, authFailuresPerMinute: 10_000 },
  });
  open.push({ app, db, fake });
  const addUser = (n: string, role: "user" | "super-admin", email: string) => {
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, ?, 0)",
    ).run(`acc-${n}`, email, role);
    const cookie = `${SESSION_COOKIE}=${app.sessions.create({ subject: `acc-${n}`, email })}`;
    return { email, headers: { cookie, ...SAME_ORIGIN } };
  };
  const a = addUser("a", "user", "a@example.test");
  const root = addUser("root", "super-admin", ROOT_EMAIL);
  // The shared address book (C4) lives in the service account "g".
  fake.seed("AddressBook", {
    id: "ab1",
    name: "CRM contacts",
    shareWith: {},
  } as never);
  db.prepare(
    "insert into shared_book (id, address_book_id, account_id, name, created_at) values (1, 'ab1', 'g', 'CRM contacts', 'now')",
  ).run();
  const sharedWith = () =>
    Object.keys(
      (fake.objects("AddressBook")[0] as unknown as { shareWith: object })
        .shareWith,
    ).sort();
  db.prepare(
    "insert into users (stalwart_account_id, email, role, created_at) values ('d', 'alice@cosmohpi.com', 'user', 0)",
  ).run();
  const login = (email: string, password: string) =>
    app.inject({
      method: "POST",
      url: "/api/auth/login",
      headers: SAME_ORIGIN,
      payload: { email, password },
    });
  return { app, db, fake, logs, a, root, sharedWith, login };
}

const audits = (db: Db) =>
  db
    .prepare(
      "select actor, action, entity, cause, before_json, after_json from audit_log where entity = 'stalwart_account' order by id",
    )
    .all() as {
    action: string;
    cause: string | null;
    before_json: string | null;
    after_json: string | null;
  }[];
const crmRow = (db: Db, email: string) =>
  db
    .prepare("select id, role, disabled_at from users where email = ?")
    .get(email) as
    { id: number; role: string; disabled_at: number | null } | undefined;

/** Everything the CRM keeps: every table of the database, as text. */
const wholeDatabase = (db: Db) => {
  const tables = db
    .prepare("select name from sqlite_master where type = 'table'")
    .all() as { name: string }[];
  return tables
    .map(({ name }) =>
      JSON.stringify(db.prepare(`select * from "${name}"`).all()),
    )
    .join("\n");
};

describe("administration: accounts", () => {
  it("lists the Stalwart accounts and tells which ones have a CRM user", async () => {
    const { app, root, fake, db } = await setup();
    fake.seed("x:Account", account("p1", "ev") as never);
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values ('p1', 'ev@mail.theconnective.fr', 'user', 0)",
    ).run();
    fake.seed("x:Account", account("p2", "em") as never);

    const res = await app.inject({
      url: "/api/admin/accounts",
      headers: root.headers,
    });

    expect(res.statusCode).toBe(200);
    const byId = Object.fromEntries(
      res.json().map((x: { id: string }) => [x.id, x]),
    );
    expect(byId.p1).toMatchObject({ adopted: true, role: "user" });
    expect(byId.p2).toMatchObject({ adopted: false, role: null });
    expect(byId.d).toMatchObject({ name: "alice", hasPassword: true });
    // The credentials of the account never appear in a response.
    expect(res.body).not.toContain("argon2");
    expect(res.body).not.toContain("secret");
  });

  it("creates an account: Stalwart account, CRM user row, shared address book, audit entry", async () => {
    const { app, root, db, sharedWith } = await setup();

    const res = await app.inject({
      method: "POST",
      url: "/api/admin/accounts",
      headers: root.headers,
      payload: {
        name: "Nouveau",
        domainId: "b",
        quotaBytes: 5_000_000_000,
        password: PASSWORD,
      },
    });

    expect(res.statusCode).toBe(201);
    const created = res.json();
    expect(created).toMatchObject({
      name: "nouveau",
      email: "nouveau@cosmohpi.com",
      quotaBytes: 5_000_000_000,
      adopted: true,
      role: "user",
      hasPassword: true,
    });
    expect(crmRow(db, "nouveau@cosmohpi.com")).toMatchObject({ role: "user" });
    expect(sharedWith()).toEqual([created.id]);
    expect(audits(db).map((x) => x.action)).toEqual(["create"]);
  });

  it("refuses the super-admin role for any account but the configured one, before creating anything", async () => {
    const { app, root, fake } = await setup();
    const before = fake.objects("x:Account").length;

    const res = await app.inject({
      method: "POST",
      url: "/api/admin/accounts",
      headers: root.headers,
      payload: {
        name: "boss",
        domainId: "b",
        role: "super-admin",
        password: PASSWORD,
      },
    });

    expect(res.statusCode).toBe(422);
    expect(fake.objects("x:Account")).toHaveLength(before);
  });

  it("lets a new user sign in with the password the super-admin chose, and a reset replaces it", async () => {
    const { app, root, login } = await setup();
    await app.inject({
      method: "POST",
      url: "/api/admin/accounts",
      headers: root.headers,
      payload: { name: "marie", domainId: "b", password: PASSWORD },
    });
    expect((await login("marie@cosmohpi.com", PASSWORD)).statusCode).toBe(200);
    expect(
      (await login("marie@cosmohpi.com", "wrong-pass-123")).statusCode,
    ).toBe(401);

    const list = await app.inject({
      url: "/api/admin/accounts",
      headers: root.headers,
    });
    const id = list.json().find((x: { name: string }) => x.name === "marie")
      .id as string;
    const reset = await app.inject({
      method: "POST",
      url: `/api/admin/accounts/${id}/password`,
      headers: root.headers,
      payload: { password: NEW_PASSWORD },
    });

    expect(reset.statusCode).toBe(204);
    expect((await login("marie@cosmohpi.com", PASSWORD)).statusCode).toBe(401);
    expect((await login("marie@cosmohpi.com", NEW_PASSWORD)).statusCode).toBe(
      200,
    );
  });

  it("sets the first password of an adopted account that has none, then the user can sign in", async () => {
    const { app, root, fake, login } = await setup();
    fake.seed("x:Account", account("p2", "em") as never);
    await app.inject({
      method: "POST",
      url: "/api/admin/accounts/adopt",
      headers: root.headers,
      payload: {},
    });
    expect((await login("em@mail.theconnective.fr", PASSWORD)).statusCode).toBe(
      401,
    );

    const res = await app.inject({
      method: "POST",
      url: "/api/admin/accounts/p2/password",
      headers: root.headers,
      payload: { password: PASSWORD },
    });

    expect(res.statusCode).toBe(204);
    expect((await login("em@mail.theconnective.fr", PASSWORD)).statusCode).toBe(
      200,
    );
  });

  it("never stores, returns or logs a password: not in the database, the audit log, the responses or the logs", async () => {
    const { app, root, db, logs } = await setup();
    const responses: string[] = [];
    const call = async (opts: object) => {
      const res = await app.inject({ headers: root.headers, ...opts });
      responses.push(res.body);
      return res;
    };
    const made = await call({
      method: "POST",
      url: "/api/admin/accounts",
      payload: { name: "secretive", domainId: "b", password: PASSWORD },
    });
    await call({
      method: "POST",
      url: `/api/admin/accounts/${made.json().id}/password`,
      payload: { password: NEW_PASSWORD },
    });
    // A refused password (too short) is echoed nowhere either.
    await call({
      method: "POST",
      url: `/api/admin/accounts/${made.json().id}/password`,
      payload: { password: "short" },
    });
    await call({ url: "/api/admin/accounts" });
    await call({
      method: "DELETE",
      url: `/api/admin/accounts/${made.json().id}`,
    });

    const everywhere = [wholeDatabase(db), logs.join("\n"), ...responses];
    for (const text of everywhere) {
      expect(text).not.toContain(PASSWORD);
      expect(text).not.toContain(NEW_PASSWORD);
    }
    expect(logs.length).toBeGreaterThan(0);
  });

  it("adopts the accounts that have no CRM user: row with the role, shared book, and the super-admin row left as it is", async () => {
    const { app, root, fake, db, sharedWith } = await setup();
    fake.seed("x:Account", account("p1", "ev") as never);
    fake.seed("x:Account", account("p2", "em") as never);
    fake.seed("x:Account", {
      ...account("acc-root", "admin"),
      emailAddress: ROOT_EMAIL,
    } as never);

    const res = await app.inject({
      method: "POST",
      url: "/api/admin/accounts/adopt",
      headers: root.headers,
      payload: {},
    });

    expect(res.statusCode).toBe(200);
    const emails = res
      .json()
      .adopted.map((x: { email: string }) => x.email)
      .sort();
    expect(emails).toEqual([
      "em@mail.theconnective.fr",
      "ev@mail.theconnective.fr",
    ]);
    expect(crmRow(db, "ev@mail.theconnective.fr")).toMatchObject({
      role: "user",
    });
    expect(crmRow(db, "em@mail.theconnective.fr")).toMatchObject({
      role: "user",
    });
    expect(crmRow(db, ROOT_EMAIL)).toMatchObject({ role: "super-admin" });
    expect(sharedWith()).toEqual(["p1", "p2"]);
  });

  it("is idempotent: a second adoption creates no row, no audit entry and no second sharing", async () => {
    const { app, root, fake, db, sharedWith } = await setup();
    fake.seed("x:Account", account("p1", "ev") as never);
    const run = () =>
      app.inject({
        method: "POST",
        url: "/api/admin/accounts/adopt",
        headers: root.headers,
        payload: {},
      });
    await run();
    const users = db.prepare("select count(*) as n from users").get();
    const trail = audits(db).length;

    const again = await run();

    expect(again.json()).toEqual({ adopted: [], alreadyAdopted: [] });
    expect(db.prepare("select count(*) as n from users").get()).toEqual(users);
    expect(audits(db)).toHaveLength(trail);
    expect(sharedWith()).toEqual(["p1"]);
  });

  it("repeats a missing sharing when the account is named explicitly", async () => {
    const { app, root, fake, db, sharedWith } = await setup();
    fake.seed("x:Account", account("p1", "ev") as never);
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values ('p1', 'ev@mail.theconnective.fr', 'user', 0)",
    ).run();

    const res = await app.inject({
      method: "POST",
      url: "/api/admin/accounts/adopt",
      headers: root.headers,
      payload: { accountIds: ["p1"] },
    });

    expect(res.json()).toEqual({ adopted: [], alreadyAdopted: ["p1"] });
    expect(sharedWith()).toEqual(["p1"]);
  });

  it("edits the description and the quota", async () => {
    const { app, root, fake } = await setup();
    fake.seed("x:Account", account("p1", "ev") as never);

    const res = await app.inject({
      method: "PATCH",
      url: "/api/admin/accounts/p1",
      headers: root.headers,
      payload: { description: "CRO", quotaBytes: 2_000_000_000 },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      description: "CRO",
      quotaBytes: 2_000_000_000,
    });
  });

  it("disables an account: its session ends, it cannot sign in, and enabling restores it", async () => {
    const { app, root, fake, login, db } = await setup();
    fake.seed("x:Account", account("p1", "ev") as never);
    await app.inject({
      method: "POST",
      url: "/api/admin/accounts/adopt",
      headers: root.headers,
      payload: {},
    });
    await app.inject({
      method: "POST",
      url: "/api/admin/accounts/p1/password",
      headers: root.headers,
      payload: { password: PASSWORD },
    });
    const signedIn = await login("ev@mail.theconnective.fr", PASSWORD);
    expect(signedIn.statusCode).toBe(200);
    const cookie = String([signedIn.headers["set-cookie"]].flat()[0]).split(
      ";",
    )[0]!;
    const session = () =>
      app.inject({ url: "/auth/session", headers: { cookie } });
    expect((await session()).statusCode).toBe(200);

    const off = await app.inject({
      method: "PATCH",
      url: "/api/admin/accounts/p1",
      headers: root.headers,
      payload: { disabled: true },
    });

    expect(off.json()).toMatchObject({ disabled: true });
    expect((await session()).statusCode).toBe(401);
    expect((await login("ev@mail.theconnective.fr", PASSWORD)).statusCode).toBe(
      401,
    );
    await app.inject({
      method: "PATCH",
      url: "/api/admin/accounts/p1",
      headers: root.headers,
      payload: { disabled: false },
    });
    expect((await login("ev@mail.theconnective.fr", PASSWORD)).statusCode).toBe(
      200,
    );
    expect(crmRow(db, "ev@mail.theconnective.fr")?.disabled_at).toBeNull();
  });

  it("disabling an account purges its private mail index and leaves the others", async () => {
    const { app, root, fake, db } = await setup();
    fake.seed("x:Account", account("p1", "ev") as never);
    await app.inject({
      method: "POST",
      url: "/api/admin/accounts/adopt",
      headers: root.headers,
      payload: {},
    });
    const ev = crmRow(db, "ev@mail.theconnective.fr")!;
    const other = (
      db
        .prepare("select id from users where email = ?")
        .get("a@example.test") as {
        id: number;
      }
    ).id;
    const scope = mailScope(db);
    const msg = (emailId: string) => ({
      emailId,
      threadId: null,
      receivedAt: 1,
      direction: "in" as const,
      mailboxRole: null,
      subject: "s",
      hasAttachment: false,
      senderVerified: null,
      parties: [{ role: "from" as const, address: "x@example.test" }],
    });
    scope.upsertMessages(ev.id, [msg("m1")]);
    scope.upsertMessages(other, [msg("m1")]);

    await app.inject({
      method: "PATCH",
      url: "/api/admin/accounts/p1",
      headers: root.headers,
      payload: { disabled: true },
    });

    expect(scope.getMessage(ev.id, "m1")).toBeNull();
    expect(scope.getCorrespondent(ev.id, "x@example.test")).toBeNull();
    expect(scope.getMessage(other, "m1")).not.toBeNull();
  });

  it("disabling an account purges its private event index and leaves the others", async () => {
    const { app, root, fake, db } = await setup();
    fake.seed("x:Account", account("p1", "ev") as never);
    await app.inject({
      method: "POST",
      url: "/api/admin/accounts/adopt",
      headers: root.headers,
      payload: {},
    });
    const ev = crmRow(db, "ev@mail.theconnective.fr")!;
    const other = (
      db
        .prepare("select id from users where email = ?")
        .get("a@example.test") as { id: number }
    ).id;
    const scope = eventScope(db);
    const event = {
      uid: "u1",
      jmapId: "j1",
      start: 1,
      end: 2,
      title: "t",
      organizer: "",
      attendees: ["x@example.test"],
    };
    scope.upsertEvents(ev.id, [event]);
    scope.upsertEvents(other, [event]);
    scope.setState(ev.id, { cursor: "v1", reconciledAt: 1 }, 1);

    await app.inject({
      method: "PATCH",
      url: "/api/admin/accounts/p1",
      headers: root.headers,
      payload: { disabled: true },
    });

    expect(scope.getEvent(ev.id, "u1")).toBeNull();
    expect(scope.listByAddress(ev.id, "x@example.test")).toEqual([]);
    expect(scope.getState(ev.id).cursor).toBeNull();
    expect(scope.getEvent(other, "u1")).not.toBeNull();
  });

  const adoptedWithAppPassword = async (
    ctx: Awaited<ReturnType<typeof setup>>,
  ) => {
    const { app, root, fake } = ctx;
    fake.seed(
      "x:Account",
      account("p1", "ev", {
        credentials: {
          "1": { "@type": "AppPassword", secret: "app-pass-phone" },
          "2": { "@type": "ApiKey", secret: "api-key-script" },
        },
      }) as never,
    );
    await app.inject({
      method: "POST",
      url: "/api/admin/accounts/adopt",
      headers: root.headers,
      payload: {},
    });
    expect(fake.appPasswordAccepted("ev", "app-pass-phone")).toBe(true);
  };

  it("cuts the app passwords and API keys on Stalwart when an account is disabled, after the audit entry, and enabling recreates nothing", async () => {
    const ctx = await setup();
    const { app, root, fake, db } = ctx;
    await adoptedWithAppPassword(ctx);
    let auditedBeforeCut: boolean | undefined;
    const original = fake.requests.push.bind(fake.requests);
    fake.requests.push = (...items) => {
      for (const item of items) {
        if (JSON.stringify(item.body ?? "").includes("credentials/")) {
          auditedBeforeCut = audits(db).some((x) =>
            x.cause?.startsWith("app-passwords-revoked"),
          );
        }
      }
      return original(...items);
    };

    await app.inject({
      method: "PATCH",
      url: "/api/admin/accounts/p1",
      headers: root.headers,
      payload: { disabled: true },
    });

    expect(auditedBeforeCut).toBe(true);
    expect(fake.appPasswordAccepted("ev", "app-pass-phone")).toBe(false);
    expect(fake.appPasswordAccepted("ev", "api-key-script")).toBe(false);
    await app.inject({
      method: "PATCH",
      url: "/api/admin/accounts/p1",
      headers: root.headers,
      payload: { disabled: false },
    });
    expect(fake.appPasswordAccepted("ev", "app-pass-phone")).toBe(false);
  });

  it("revokes the app passwords when the password is reset", async () => {
    const ctx = await setup();
    await adoptedWithAppPassword(ctx);

    const res = await ctx.app.inject({
      method: "POST",
      url: "/api/admin/accounts/p1/password",
      headers: ctx.root.headers,
      payload: { password: PASSWORD },
    });

    expect(res.statusCode).toBe(204);
    expect(ctx.fake.appPasswordAccepted("ev", "app-pass-phone")).toBe(false);
  });

  it("refuses a password shorter than 15 characters, at creation and at reset, before Stalwart is reached", async () => {
    const { app, root, fake } = await setup();
    const short = "Fourteen-chars";
    expect(short).toHaveLength(14);
    fake.requests.length = 0;

    const created = await app.inject({
      method: "POST",
      url: "/api/admin/accounts",
      headers: root.headers,
      payload: { name: "marie", domainId: "b", password: short },
    });
    const reset = await app.inject({
      method: "POST",
      url: "/api/admin/accounts/d/password",
      headers: root.headers,
      payload: { password: short },
    });

    expect(created.statusCode).toBe(400);
    expect(reset.statusCode).toBe(400);
    expect(fake.requests).toEqual([]);
  });

  describe("protected accounts", () => {
    const protectedSetup = async () => {
      const ctx = await setup();
      const { app, fake, db } = ctx;
      fake.seed(
        "x:Account",
        account("r1", "admin", { emailAddress: ROOT_EMAIL }) as never,
      );
      db.prepare(
        "update users set stalwart_account_id = 'r1' where role = 'super-admin'",
      ).run();
      fake.seed("x:Account", account("p1", "ev") as never);
      db.prepare(
        "insert into users (stalwart_account_id, email, role, created_at) values ('p1', 'ev@mail.theconnective.fr', 'user', 0)",
      ).run();
      // A super-admin session whose subject is the plain account p1: "one's own account".
      const own = {
        cookie: `${SESSION_COOKIE}=${app.sessions.create({ subject: "p1", email: ROOT_EMAIL })}`,
        ...SAME_ORIGIN,
      };
      fake.requests.length = 0;
      return { ...ctx, own };
    };

    it("refuses with 422 to delete the super-admin account, before any Stalwart call", async () => {
      const { app, root, fake, db } = await protectedSetup();

      const res = await app.inject({
        method: "DELETE",
        url: "/api/admin/accounts/r1",
        headers: root.headers,
      });

      expect(res.statusCode).toBe(422);
      expect(fake.requests).toEqual([]);
      expect(crmRow(db, ROOT_EMAIL)?.role).toBe("super-admin");
    });

    it("refuses with 422 to disable the super-admin account, before any Stalwart call", async () => {
      const { app, root, fake, db } = await protectedSetup();

      const res = await app.inject({
        method: "PATCH",
        url: "/api/admin/accounts/r1",
        headers: root.headers,
        payload: { disabled: true },
      });

      expect(res.statusCode).toBe(422);
      expect(fake.requests).toEqual([]);
      expect(crmRow(db, ROOT_EMAIL)?.disabled_at).toBeNull();
    });

    it("refuses with 422 to delete one's own account, before any Stalwart call", async () => {
      const { app, own, fake, db } = await protectedSetup();

      const res = await app.inject({
        method: "DELETE",
        url: "/api/admin/accounts/p1",
        headers: own,
      });

      expect(res.statusCode).toBe(422);
      expect(fake.requests).toEqual([]);
      expect(crmRow(db, "ev@mail.theconnective.fr")).toBeDefined();
    });

    it("refuses with 422 to disable one's own account, before any Stalwart call", async () => {
      const { app, own, fake } = await protectedSetup();

      const res = await app.inject({
        method: "PATCH",
        url: "/api/admin/accounts/p1",
        headers: own,
        payload: { disabled: true },
      });

      expect(res.statusCode).toBe(422);
      expect(fake.requests).toEqual([]);
    });
  });

  it("hands every table that references users.id to the super-admin when an account is deleted", async () => {
    const { app, root, fake, db } = await setup();
    fake.seed("x:Account", account("p1", "ev") as never);
    await app.inject({
      method: "POST",
      url: "/api/admin/accounts/adopt",
      headers: root.headers,
      payload: {},
    });
    // Every foreign key to users(id) in the schema, found rather than listed.
    const referencing = (
      db
        .prepare("select name from sqlite_master where type = 'table'")
        .all() as { name: string }[]
    ).flatMap(({ name }) =>
      (
        db.prepare(`pragma foreign_key_list("${name}")`).all() as {
          table: string;
          from: string;
        }[]
      )
        .filter((fk) => fk.table === "users")
        .map((fk) => ({ table: name, column: fk.from })),
    );
    // Appointment links cascade with their organizer's account (their calendar is gone with it).
    // Push rows (subscriptions, prefs, cursors, ledger), intake rows, mail links and the private mail index cascade the same way.
    const reassigned = referencing.filter(
      (r) =>
        r.table !== "appointments" &&
        // API keys cascade with their owner: a deleted account's keys must die, not pass to the super-admin.
        r.table !== "api_tokens" &&
        !r.table.startsWith("push_") &&
        !r.table.startsWith("intake_") &&
        !r.table.startsWith("mail_") &&
        // OAuth grants (and their codes and tokens) cascade with their user.
        !r.table.startsWith("oauth_") &&
        !r.table.startsWith("event_") &&
        // Assistant tasks are private to their owner and cascade with the user.
        r.table !== "assistant_tasks" &&
        // Automations send data outward on their owner's behalf: they die with the user.
        r.table !== "automations" &&
        // Sequences and their enrollments are private to the owner and die with the user.
        !r.table.startsWith("sequence") &&
        // Snooze and pin of a user's conversations are private and cascade with the user.
        r.table !== "conversation_prefs" &&
        // Notification center items are private to their user and cascade with them.
        r.table !== "notifications",
    );
    expect(referencing.map((r) => r.table).sort()).toEqual([
      "api_tokens",
      "appointments",
      "assistant_tasks",
      "automations",
      "companies",
      "company_notes",
      "contact_notes",
      "contact_refs",
      "conversation_prefs",
      "custom_records",
      "deal_notes",
      "deals",
      "event_index",
      "event_index_state",
      "intake_cursors",
      "intake_log",
      "intake_pending",
      "intake_prefs",
      "mail_correspondent",
      "mail_index",
      "mail_index_state",
      "mail_links",
      "notifications",
      "oauth_grants",
      "push_cursors",
      "push_prefs",
      "push_sent",
      "push_subscriptions",
      "sequence_enrollments",
      "sequences",
      "tasks",
    ]);
    const appointmentFk = (
      db.prepare('pragma foreign_key_list("appointments")').all() as {
        table: string;
        from: string;
        on_delete: string;
      }[]
    ).find((fk) => fk.table === "users");
    expect(appointmentFk).toMatchObject({
      from: "organizer_account_id",
      on_delete: "CASCADE",
    });
    const ev = db
      .prepare("select id from users where email = 'ev@mail.theconnective.fr'")
      .get() as { id: number };
    const rootId = (
      db.prepare("select id from users where role = 'super-admin'").get() as {
        id: number;
      }
    ).id;
    db.prepare("insert into companies (name, owner_id) values ('Acme', ?)").run(
      ev.id,
    );
    db.prepare(
      "insert into deals (name, stage, owner_id) values ('D', 'new', ?)",
    ).run(ev.id);
    db.prepare(
      "insert into contact_refs (stalwart_id, owner_id) values ('c1', ?)",
    ).run(ev.id);
    db.prepare("insert into tasks (contact_id, owner_id) values (1, ?)").run(
      ev.id,
    );
    db.prepare(
      "insert into contact_notes (contact_id, owner_id) values (1, ?)",
    ).run(ev.id);
    db.prepare(
      "insert into company_notes (company_id, owner_id) values (1, ?)",
    ).run(ev.id);
    db.prepare("insert into deal_notes (deal_id, owner_id) values (1, ?)").run(
      ev.id,
    );
    db.prepare(
      "insert into custom_objects (key, label, label_plural) values ('contrat', 'Contrat', 'Contrats')",
    ).run();
    db.prepare(
      "insert into custom_records (object_id, owner_id) values (1, ?)",
    ).run(ev.id);

    const res = await app.inject({
      method: "DELETE",
      url: "/api/admin/accounts/p1",
      headers: root.headers,
    });

    expect(res.statusCode).toBe(204);
    for (const { table, column } of reassigned) {
      expect(
        db
          .prepare(`select count(*) as n from ${table} where ${column} = ?`)
          .get(ev.id),
      ).toEqual({ n: 0 });
      expect(
        db
          .prepare(`select count(*) as n from ${table} where ${column} = ?`)
          .get(rootId),
      ).toEqual({ n: 1 });
    }
  });

  it("deletes the appointment links of a deleted account with it", async () => {
    const { app, root, fake, db } = await setup();
    fake.seed("x:Account", account("p1", "ev") as never);
    await app.inject({
      method: "POST",
      url: "/api/admin/accounts/adopt",
      headers: root.headers,
      payload: {},
    });
    db.prepare(
      "insert into appointments (uid, organizer_account_id, resource_href) values ('gone', 'p1', '/gone.ics')",
    ).run();
    db.prepare(
      "insert into appointments (uid, organizer_account_id, resource_href) select 'kept', stalwart_account_id, '/kept.ics' from users where role = 'super-admin'",
    ).run();

    const res = await app.inject({
      method: "DELETE",
      url: "/api/admin/accounts/p1",
      headers: root.headers,
    });

    expect(res.statusCode).toBe(204);
    const remaining = db
      .prepare("select uid from appointments order by uid")
      .all() as { uid: string }[];
    expect(remaining).toEqual([{ uid: "kept" }]);
  });

  it("refuses to disable an account that has no CRM user yet", async () => {
    const { app, root, fake } = await setup();
    fake.seed("x:Account", account("p2", "em") as never);

    const res = await app.inject({
      method: "PATCH",
      url: "/api/admin/accounts/p2",
      headers: root.headers,
      payload: { disabled: true },
    });

    expect(res.statusCode).toBe(422);
  });

  it("writes the audit snapshot before the destroy call, then removes the CRM user and hands its records to the super-admin", async () => {
    const { app, root, fake, db } = await setup();
    fake.seed("x:Account", account("p1", "ev") as never);
    await app.inject({
      method: "POST",
      url: "/api/admin/accounts/adopt",
      headers: root.headers,
      payload: {},
    });
    const owner = db
      .prepare("select id from users where email = 'ev@mail.theconnective.fr'")
      .get() as { id: number };
    const rootId = (
      db.prepare("select id from users where role = 'super-admin'").get() as {
        id: number;
      }
    ).id;
    db.prepare("insert into companies (name, owner_id) values ('Acme', ?)").run(
      owner.id,
    );
    let auditedBeforeDestroy: boolean | undefined;
    const original = fake.requests.push.bind(fake.requests);
    fake.requests.push = (...items) => {
      for (const item of items) {
        if (JSON.stringify(item.body ?? "").includes('"destroy"')) {
          auditedBeforeDestroy = audits(db).some((x) => x.action === "delete");
        }
      }
      return original(...items);
    };

    const res = await app.inject({
      method: "DELETE",
      url: "/api/admin/accounts/p1",
      headers: root.headers,
    });

    expect(res.statusCode).toBe(204);
    expect(auditedBeforeDestroy).toBe(true);
    const entry = audits(db).find((x) => x.action === "delete")!;
    expect(JSON.parse(entry.before_json!)).toMatchObject({
      id: "p1",
      email: "ev@mail.theconnective.fr",
      role: "user",
    });
    expect(entry.before_json).not.toContain("secret");
    expect(crmRow(db, "ev@mail.theconnective.fr")).toBeUndefined();
    expect(
      db.prepare("select owner_id from companies where name = 'Acme'").get(),
    ).toEqual({ owner_id: rootId });
    const gone = await app.inject({
      url: "/api/admin/accounts/p1",
      headers: root.headers,
    });
    expect(gone.statusCode).toBe(404);
  });

  it("keeps the account, its CRM user and the trail when Stalwart refuses the delete", async () => {
    const { app, root, fake, db } = await setup();
    fake.seed("x:Account", account("p1", "ev") as never);
    await app.inject({
      method: "POST",
      url: "/api/admin/accounts/adopt",
      headers: root.headers,
      payload: {},
    });
    fake.failDestroy(409);

    const res = await app.inject({
      method: "DELETE",
      url: "/api/admin/accounts/p1",
      headers: root.headers,
    });

    expect(res.statusCode).toBeGreaterThanOrEqual(500);
    expect(crmRow(db, "ev@mail.theconnective.fr")).toBeDefined();
    expect(audits(db).map((x) => x.cause ?? x.action)).toContain(
      "delete-failed:p1",
    );
  });

  it("has no route that creates an account outside Administration", async () => {
    const { app } = await setup();
    await app.ready();
    const creators = app.routeTable
      .filter(
        ({ method, url }) =>
          method === "POST" &&
          /\/(accounts|users)(\/adopt)?$/.test(url) &&
          !url.startsWith("/api/admin/"),
      )
      .map(({ method, url }) => `${method} ${url}`);
    expect(creators).toEqual([]);
  });

  it("answers 403 to a user on every account route, even for their own account, and never reaches Stalwart", async () => {
    const { app, a, fake } = await setup();
    const routes = [
      ["GET", "/api/admin/accounts"],
      ["GET", "/api/admin/accounts/acc-a"],
      ["POST", "/api/admin/accounts/acc-a/password", { password: PASSWORD }],
      ["PATCH", "/api/admin/accounts/acc-a", { description: "x" }],
      ["POST", "/api/admin/accounts/adopt", {}],
      ["DELETE", "/api/admin/accounts/acc-a"],
    ] as const;
    for (const [method, url, payload] of routes) {
      const res = await app.inject({
        method,
        url,
        headers: a.headers,
        payload,
      });
      expect(res.statusCode, `${method} ${url}`).toBe(403);
    }
    expect(fake.requests).toEqual([]);
  });

  it("gives the super-admin role to the configured email only", () => {
    expect(roleFor(ROOT_EMAIL, undefined, ROOT_EMAIL)).toBe("super-admin");
    expect(roleFor("x@y.test", "user", ROOT_EMAIL)).toBe("user");
    expect(() => roleFor("x@y.test", "super-admin", ROOT_EMAIL)).toThrow(
      /configured super-admin/,
    );
  });
});
