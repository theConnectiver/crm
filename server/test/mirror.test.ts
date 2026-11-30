import { afterEach, describe, expect, it } from "vitest";
import { buildApp, type AppDeps } from "../src/app.ts";
import { fetchAllCards } from "../src/stalwart/reconcile.ts";
import type { JmapClient } from "../src/stalwart/client.ts";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase } from "../src/db/open.ts";
import {
  FAKE_TOKEN,
  startFakeJmapServer,
  type FakeJmapServer,
} from "./fixtures/jmap-server.ts";
import { testConfig } from "./helpers.ts";

const closers: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (closers.length) await closers.pop()!();
});

const card = (i: number, org?: string) => ({
  "@type": "Card",
  version: "1.0",
  name: {
    "@type": "Name",
    components: [
      { "@type": "NameComponent", kind: "given", value: `First${i}` },
      { "@type": "NameComponent", kind: "surname", value: `Last${i}` },
    ],
  },
  emails: { e1: { "@type": "EmailAddress", address: `c${i}@x.example` } },
  ...(org
    ? { organizations: { o1: { "@type": "Organization", name: org } } }
    : {}),
});

async function fixture(cards = 0) {
  const server = await startFakeJmapServer();
  closers.push(() => server.close());
  for (let i = 1; i <= cards; i++) server.seed(card(i));
  return server;
}

async function setup(
  server: FakeJmapServer,
  options: {
    env?: Record<string, string>;
    deps?: Partial<AppDeps>;
  } = {},
) {
  const config = testConfig({
    STALWART_SERVICE_TOKEN: FAKE_TOKEN,
    STALWART_URL: server.origin,
    EGRESS_ALLOWED_HOSTS: server.host,
    ...options.env,
  });
  const db = openDatabase(config.databasePath);
  migrate(db);
  const app = await buildApp({
    config,
    db,
    logSink: () => {},
    ...options.deps,
  });
  closers.push(async () => {
    await app.close();
    db.close();
  });
  const { token } = app.tokens.create("test", "write");
  const { token: readToken } = app.tokens.create("reader", "read");
  const auth = { authorization: `Bearer ${token}` };
  const call = (method: string, url: string, payload?: object) =>
    app.inject({ method: method as "GET", url, headers: auth, payload });
  return { app, db, call, readAuth: { authorization: `Bearer ${readToken}` } };
}

const count = (db: ReturnType<typeof openDatabase>) =>
  (db.prepare("select count(*) as n from contact_refs").get() as { n: number })
    .n;

describe("full import", () => {
  it("copies 500 cards and the count equals Stalwart's", async () => {
    const server = await fixture(500);
    const { app, db, call } = await setup(server);

    await app.mirror!.tick();

    expect(count(db)).toBe(500);
    expect(server.count()).toBe(500);
    const status = (await call("GET", "/api/sync/status")).json();
    expect(status).toMatchObject({
      configured: true,
      stalwart: "up",
      mirrorCount: 500,
      hasStateToken: true,
      consecutiveFailures: 0,
    });
    expect(status.drift).toMatchObject({
      stalwartCount: 500,
      mirrorCount: 500,
    });
    const row = db
      .prepare("select * from contact_refs where first_name = 'First7'")
      .get() as Record<string, unknown>;
    expect(row).toMatchObject({
      last_name: "Last7",
      email_jsonb: '[{"email":"c7@x.example","type":"Other"}]',
    });
    expect(row.stalwart_id).toBeTruthy();
    expect(row.synced_at).toBeTruthy();
  });

  it("links a contact to the company named by its organization", async () => {
    const server = await fixture();
    server.seed(card(1, "ACME"));
    const { app, db } = await setup(server);
    db.prepare("insert into companies (name) values ('Acme')").run();

    await app.mirror!.tick();

    expect(db.prepare("select company_id from contact_refs").get()).toEqual({
      company_id: 1,
    });
  });
});

describe("incremental sync", () => {
  it("reflects a create, an update and a delete after one tick", async () => {
    const server = await fixture(3);
    const { app, db, call } = await setup(server);
    await app.mirror!.tick();
    const ids = db
      .prepare("select stalwart_id from contact_refs order by id")
      .all()
      .map((r) => (r as { stalwart_id: string }).stalwart_id);
    // Arrange: CRM-only data on the contact that will be deleted.
    db.prepare("insert into tasks (contact_id, text) values (3, 'call')").run();
    db.prepare(
      "insert into contact_notes (contact_id, text) values (3, 'met')",
    ).run();
    const callsBefore = server.apiCalls("ContactCard/get").length;

    server.seed(card(4));
    server.seed({ ...card(0) }); // created then destroyed below
    const doomed = server.seed(card(5));
    // simulate a destroy through the change log
    await destroy(server, ids[2]!);
    await destroy(server, doomed);
    // an update must go through the log too
    await patch(server, ids[0]!, { "titles/t1/name": "VP" });

    await app.mirror!.tick();

    expect(count(db)).toBe(server.count());
    expect(
      db
        .prepare("select title from contact_refs where stalwart_id = ?")
        .get(ids[0]),
    ).toEqual({ title: "VP" });
    expect(
      db
        .prepare("select 1 from contact_refs where stalwart_id = ?")
        .get(ids[2]),
    ).toBeUndefined();
    expect(
      server.apiCalls("ContactCard/get").length - callsBefore,
    ).toBeGreaterThan(0);
    // The destroyed contact leaves an audit snapshot with its notes and tasks.
    const audit = db
      .prepare(
        "select action, cause, before_json from audit_log where entity = 'contacts'",
      )
      .all() as { action: string; cause: string; before_json: string }[];
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      action: "delete",
      cause: "stalwart-sync",
    });
    const before = JSON.parse(audit[0]!.before_json);
    expect(before.notes[0].text).toBe("met");
    expect(before.tasks[0].text).toBe("call");
    expect((await call("GET", "/api/sync/status")).json().stalwart).toBe("up");
  });

  it("does a tick with no change without reading any card", async () => {
    const server = await fixture(2);
    const { app } = await setup(server);
    await app.mirror!.tick();
    const gets = server.apiCalls("ContactCard/get").length;

    await app.mirror!.tick();

    expect(server.apiCalls("ContactCard/get").length).toBe(gets);
  });

  it("starts over with a full import when Stalwart cannot calculate the changes", async () => {
    const server = await fixture(3);
    const { app, db } = await setup(server);
    await app.mirror!.tick();
    server.seed(card(9));
    server.expireChanges();
    server.seed(card(10));

    await app.mirror!.tick();

    expect(count(db)).toBe(5);
  });
});

describe("restore", () => {
  it("restores every contact into an emptied database", async () => {
    const server = await fixture(40);
    const first = await setup(server);
    await first.app.mirror!.tick();

    const second = await setup(server);
    expect(count(second.db)).toBe(0);
    await second.app.mirror!.tick();

    expect(count(second.db)).toBe(40);
  });

  it("restores the rows after they are wiped and the state is forgotten", async () => {
    const server = await fixture(10);
    const { app, db } = await setup(server);
    await app.mirror!.tick();
    db.prepare("delete from contact_refs").run();
    db.prepare("update sync_state set state_token = null").run();

    await app.mirror!.tick();

    expect(count(db)).toBe(10);
  });
});

describe("reconciliation", () => {
  it("lists injected drift in the report and repairs it", async () => {
    const server = await fixture(6);
    const { app, db, call } = await setup(server);
    await app.mirror!.tick();
    const rows = db
      .prepare("select id, stalwart_id from contact_refs order by id")
      .all() as { id: number; stalwart_id: string }[];
    // Drift: a missing row, a changed row, a row Stalwart does not have.
    db.prepare("delete from contact_refs where id = ?").run(rows[0]!.id);
    db.prepare("update contact_refs set title = 'Forged' where id = ?").run(
      rows[1]!.id,
    );
    db.prepare("insert into contact_refs (stalwart_id) values ('ghost')").run();

    const report = (await call("POST", "/api/sync/reconcile")).json();

    expect(report.missingInMirror).toEqual([rows[0]!.stalwart_id]);
    expect(report.mismatched).toEqual([
      {
        stalwartId: rows[1]!.stalwart_id,
        contactId: rows[1]!.id,
        fields: ["title"],
      },
    ]);
    expect(report.orphansInMirror).toEqual([
      { stalwartId: "ghost", contactId: expect.any(Number) },
    ]);
    // The report changes nothing, and the status shows it.
    expect(
      db
        .prepare("select 1 from contact_refs where stalwart_id = 'ghost'")
        .get(),
    ).toBeDefined();
    expect(
      (await call("GET", "/api/sync/status")).json().drift.missingInMirror,
    ).toHaveLength(1);

    const repaired = (await call("POST", "/api/sync/repair")).json();

    expect(repaired.repaired).toEqual({
      upserted: 2,
      removed: 1,
      deletionsHeld: 0,
    });
    expect(count(db)).toBe(6);
    expect(
      db
        .prepare("select title from contact_refs where id = ?")
        .get(rows[1]!.id),
    ).toEqual({ title: null });
    const after = (await call("POST", "/api/sync/reconcile")).json();
    expect([
      after.missingInMirror,
      after.orphansInMirror,
      after.mismatched,
    ]).toEqual([[], [], []]);
  });

  it("compares in full once the reconcile delay has passed, by the injected clock", async () => {
    const server = await fixture(3);
    const clock = { ms: Date.parse("2026-11-29T10:00:00Z") };
    const { app, db } = await setup(server, {
      deps: {
        now: () => clock.ms,
        mirror: { reconcileEveryMs: 3_600_000 },
      },
    });
    await app.mirror!.tick();
    const first = app.mirror!.status().lastReconcileAt;
    db.prepare("update contact_refs set title = 'Forged' where id = 1").run();

    clock.ms += 60_000;
    await app.mirror!.tick();
    expect(app.mirror!.status().lastReconcileAt).toBe(first);

    clock.ms += 3_600_000;
    await app.mirror!.tick();
    const status = app.mirror!.status();
    expect(status.lastReconcileAt).not.toBe(first);
    expect(status.drift?.mismatched).toHaveLength(1);
  });
});

describe("Stalwart down", () => {
  it("keeps reads working and answers 503 with a retry hint to contact writes", async () => {
    const server = await fixture(3);
    const { app, db, call } = await setup(server);
    await app.mirror!.tick();
    db.prepare(
      "insert into contact_notes (contact_id, text) values (1, 'kept')",
    ).run();
    await server.close();

    await expect(app.mirror!.tick()).rejects.toThrow();

    expect((await call("GET", "/api/contacts")).json()).toHaveLength(3);
    expect((await call("GET", "/api/contacts/1")).statusCode).toBe(200);
    expect((await call("GET", "/api/contacts_summary")).statusCode).toBe(200);
    for (const [method, url] of [
      ["POST", "/api/contacts"],
      ["PATCH", "/api/contacts/1"],
      ["DELETE", "/api/contacts/1"],
    ] as const) {
      const res = await call(
        method,
        url,
        method === "DELETE" ? undefined : { first_name: "x" },
      );
      expect(res.statusCode, `${method} ${url}`).toBe(503);
      expect(res.headers["retry-after"]).toBe("60");
      expect(res.json().message).toMatch(/try again in 60 seconds/i);
    }
    // CRM-only data stays editable.
    expect(
      (
        await call("POST", "/api/contact_notes", {
          contact_id: 1,
          text: "more",
        })
      ).statusCode,
    ).toBe(201);
    const status = (await call("GET", "/api/sync/status")).json();
    expect(status).toMatchObject({ stalwart: "down", consecutiveFailures: 1 });
    expect(status.lastError).toBeTruthy();
    expect(JSON.stringify(status)).not.toContain(FAKE_TOKEN);
    expect((await call("POST", "/api/sync/reconcile")).statusCode).toBe(503);
    expect(count(db)).toBe(3);
  });

  it("answers 503 to a command that cannot reach Stalwart, and writes stay closed until a pass succeeds", async () => {
    const server = await fixture(1);
    const { app, call } = await setup(server);
    await app.mirror!.tick();
    server.failNext(
      { status: 500 },
      { status: 500 },
      { status: 500 },
      { status: 500 },
    );

    const res = await call("POST", "/api/sync/repair");

    expect(res.statusCode).toBe(503);
    expect(res.headers["retry-after"]).toBe("60");
    expect(
      (await call("PATCH", "/api/contacts/1", { first_name: "x" })).statusCode,
    ).toBe(503);

    await app.mirror!.tick();

    // The gate is lifted: an API token has no actor, so card details answer 403 (C3).
    expect(
      (await call("PATCH", "/api/contacts/1", { first_name: "x" })).statusCode,
    ).toBe(403);
  });
});

describe("configuration and access", () => {
  it("does not start without STALWART_SERVICE_TOKEN and sends nothing to Stalwart for a contact", async () => {
    const server = await fixture(1);
    const { app, call } = await setup(server, {
      env: { STALWART_SERVICE_TOKEN: "" },
    });

    expect(app.mirror).toBeNull();
    expect((await call("GET", "/api/sync/status")).json()).toEqual({
      configured: false,
    });
    expect((await call("POST", "/api/sync/repair")).statusCode).toBe(503);
    expect(
      (await call("POST", "/api/contacts", { first_name: "x" })).statusCode,
    ).toBe(403);
    expect(server.requests).toHaveLength(0);
  });

  it("protects the sync endpoints: no credential 401, read token cannot run commands", async () => {
    const server = await fixture(1);
    const { app, readAuth } = await setup(server);

    const anonymous = await app.inject({
      method: "GET",
      url: "/api/sync/status",
    });
    const readStatus = await app.inject({
      method: "GET",
      url: "/api/sync/status",
      headers: readAuth,
    });
    const readRepair = await app.inject({
      method: "POST",
      url: "/api/sync/repair",
      headers: readAuth,
    });

    expect(anonymous.statusCode).toBe(401);
    expect(readStatus.statusCode).toBe(200);
    expect(readRepair.statusCode).toBe(403);
  });

  it("never polls by itself in test, and polls every 60 s once started", async () => {
    const server = await fixture(2);
    const timers: { fn: () => void; ms: number; cancelled: boolean }[] = [];
    const { app } = await setup(server, {
      deps: {
        mirror: {
          schedule: (fn, ms) => {
            const t = { fn, ms, cancelled: false };
            timers.push(t);
            return () => void (t.cancelled = true);
          },
        },
      },
    });
    await app.ready();
    expect(server.requests).toHaveLength(0);
    expect(timers).toHaveLength(0);

    app.mirror!.start();
    await app.mirror!.stop().then(() => undefined);
    expect(timers).toHaveLength(1);
    expect(timers[0]).toMatchObject({ ms: 60_000, cancelled: true });
    expect(app.mirror!.status().mirrorCount).toBe(2);

    // A timer firing runs one more pass.
    app.mirror!.start();
    server.seed(card(3));
    timers[1]!.fn();
    await app.mirror!.stop();
    expect(app.mirror!.status().mirrorCount).toBe(3);
  });

  it("starts polling at ready when autoStart is on", async () => {
    const server = await fixture(2);
    const { app } = await setup(server, {
      deps: { mirror: { autoStart: true } },
    });

    await app.ready();
    await app.mirror!.stop();

    expect(app.mirror!.status().mirrorCount).toBe(2);
  });
});

// ---- helpers: change Stalwart through the JMAP API, as a client would ------

async function jmap(server: FakeJmapServer, method: string, args: object) {
  const session = await fetch(`${server.origin}/jmap/session`, {
    headers: { authorization: `Bearer ${server.token}` },
  }).then((r) => r.json() as Promise<{ accounts: object }>);
  const accountId = Object.keys(session.accounts)[0];
  await fetch(`${server.origin}/jmap/api`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${server.token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      using: ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:contacts"],
      methodCalls: [[method, { accountId, ...args }, "c0"]],
    }),
  });
}
const destroy = (server: FakeJmapServer, id: string) =>
  jmap(server, "ContactCard/set", { destroy: [id] });
const patch = (server: FakeJmapServer, id: string, p: object) =>
  jmap(server, "ContactCard/set", { update: { [id]: p } });

const mirrorIds = (db: ReturnType<typeof openDatabase>) =>
  db
    .prepare("select stalwart_id from contact_refs order by id")
    .all()
    .map((r) => (r as { stalwart_id: string }).stalwart_id);

describe("deletion safety threshold", () => {
  it("removes nothing when Stalwart answers an empty list for a filled mirror", async () => {
    const server = await fixture(12);
    const { app, db, call } = await setup(server);
    await app.mirror!.tick();
    for (const id of mirrorIds(db)) await destroy(server, id);

    const res = await call("POST", "/api/sync/repair");

    expect(res.statusCode).toBe(200);
    expect(res.json().repaired.deletionsHeld).toBe(12);
    expect(count(db)).toBe(12);
    const status = (await call("GET", "/api/sync/status")).json();
    expect(status.deletionsHeld).toBe(12);
    expect(status.drift.deletionsHeld).toBe(12);
  });

  it("keeps the rows of an incremental pass that destroys half the cards, and says so", async () => {
    const server = await fixture(20);
    const { app, db, call } = await setup(server);
    await app.mirror!.tick();
    const ids = mirrorIds(db);
    for (const id of ids.slice(0, 10)) await destroy(server, id);
    server.seed(card(99)); // creations still go through

    await app.mirror!.tick();

    expect(count(db)).toBe(21);
    const status = (await call("GET", "/api/sync/status")).json();
    expect(status.deletionsHeld).toBe(10);
    expect(status.stalwart).toBe("up");
  });

  it("still applies a small number of deletions", async () => {
    const server = await fixture(20);
    const { app, db } = await setup(server);
    await app.mirror!.tick();
    await destroy(server, mirrorIds(db)[0]!);

    await app.mirror!.tick();

    expect(count(db)).toBe(19);
    expect(app.mirror!.status().deletionsHeld).toBe(0);
  });

  it("applies the held deletions with force, for a write token only", async () => {
    const server = await fixture(20);
    const { app, db, call, readAuth } = await setup(server);
    await app.mirror!.tick();
    for (const id of mirrorIds(db).slice(0, 10)) await destroy(server, id);
    await app.mirror!.tick();
    expect(count(db)).toBe(20);

    const denied = await app.inject({
      method: "POST",
      url: "/api/sync/repair?force=true",
      headers: readAuth,
    });
    expect(denied.statusCode).toBe(403);
    expect(count(db)).toBe(20);

    const res = await call("POST", "/api/sync/repair?force=true");

    expect(res.statusCode).toBe(200);
    expect(count(db)).toBe(10);
    expect(res.json().repaired).toMatchObject({
      removed: 10,
      deletionsHeld: 0,
    });
    expect(app.mirror!.status().deletionsHeld).toBe(0);
  });
});

describe("partial read of Stalwart", () => {
  const stub = (over: {
    ids: string[];
    total?: number;
    list: { id: string }[];
    notFound?: string[];
    books?: unknown[];
  }) =>
    ({
      getSession: async () => ({}),
      getAddressBooks: async () => ({
        list: over.books ?? [{ id: "ab1" }],
        notFound: [],
        state: "s",
      }),
      invoke: async () => ({ state: "s1" }),
      queryAllContactIds: async () => ({
        ids: over.ids,
        queryState: "q",
        total: over.total ?? over.ids.length,
      }),
      getContacts: async () => ({
        list: over.list,
        notFound: over.notFound ?? [],
        state: "s1",
      }),
    }) as unknown as JmapClient;

  it("throws when fewer cards than ids come back", async () => {
    const client = stub({ ids: ["a", "b", "c"], list: [{ id: "a" }] });
    await expect(fetchAllCards(client)).rejects.toThrow(/Incomplete card read/);
  });

  it("throws when the id list is shorter than the total", async () => {
    const client = stub({ ids: ["a"], total: 3, list: [{ id: "a" }] });
    await expect(fetchAllCards(client)).rejects.toThrow(
      /Incomplete contact list/,
    );
  });

  it("throws when no address book exists", async () => {
    const client = stub({ ids: [], list: [], books: [] });
    await expect(fetchAllCards(client)).rejects.toThrow(/no address book/);
  });

  it("counts notFound ids as read", async () => {
    const client = stub({
      ids: ["a", "b"],
      list: [{ id: "a" }],
      notFound: ["b"],
    });
    await expect(fetchAllCards(client)).resolves.toMatchObject({
      cards: [{ id: "a" }],
    });
  });

  it("fails the pass and leaves the mirror untouched on an incomplete read", async () => {
    const server = await fixture(5);
    const { app, db, call } = await setup(server);
    await app.mirror!.tick();
    db.prepare("update sync_state set state_token = null").run();
    // Fault: the card read drops cards without saying so.
    server.expireChanges();
    const before = db.prepare("select * from contact_refs order by id").all();
    const original = JSON.stringify(before);
    server.setDropGet(2);

    await expect(app.mirror!.tick()).rejects.toThrow();

    expect(
      JSON.stringify(
        db.prepare("select * from contact_refs order by id").all(),
      ),
    ).toBe(original);
    const status = (await call("GET", "/api/sync/status")).json();
    expect(status.consecutiveFailures).toBe(1);
    expect(status.lastError).toMatch(/Incomplete card read/);
  });
});
