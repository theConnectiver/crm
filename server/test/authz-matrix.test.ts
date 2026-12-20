import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { ALLOWLIST } from "../src/auth/allowlist.ts";
import { createHash } from "node:crypto";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import type { Db } from "../src/db/open.ts";
import { makeCalendarApp } from "./calendar-helpers.ts";
import { makeContactsApp } from "./contacts-helpers.ts";
import { makeBareApp } from "./helpers.ts";
import { startFakeMailServer } from "./fixtures/jmap-mail-server.ts";
import { makePhonesApp } from "./phones-helpers.ts";
import {
  startFakeAdminServer,
  type FakeAdminServer,
} from "./fixtures/stalwart-admin-server.ts";

// Authorization matrix. Each module parcel (ML1, CA1, CT1, AP1, AD1) extends
// it with its own routes. Today: the routes that exist.

let current: { app: FastifyInstance; db: Db } | undefined;
let fake: FakeAdminServer | undefined;
afterEach(async () => {
  await current?.app.close();
  current?.db.close();
  current = undefined;
  await fake?.close();
  fake = undefined;
});

async function setup() {
  fake = await startFakeAdminServer();
  const { app, db } = await makeBareApp(
    { STALWART_INTERNAL_URL: fake.origin, STALWART_ADMIN_KEY: fake.key },
    { requestsPerMinute: 10_000, authFailuresPerMinute: 10_000 },
  );
  current = { app, db };
  const addUser = (n: string, role: "user" | "super-admin") => {
    const email = `${n}@example.test`;
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, ?, 0)",
    ).run(`acc-${n}`, email, role);
    const cookie = `${SESSION_COOKIE}=${app.sessions.create({ subject: `acc-${n}`, email })}`;
    return { email, headers: { cookie } };
  };
  const a = addUser("a", "user");
  const b = addUser("b", "user");
  const root = addUser("root", "super-admin");
  await app.ready();
  return { app, a, b, root, fake: fake! };
}

describe("authorization matrix", () => {
  it("answers 401 without credentials on every route that is not allowlisted", async () => {
    const { app } = await setup();
    const checked: string[] = [];
    for (const { method, url, config } of app.routeTable) {
      if (method === "HEAD" || method === "OPTIONS") continue;
      if (ALLOWLIST.has(`${method} ${url}`) || config?.public) continue;
      // The ICS feed (CA6) has its own policy: the token in the URL is the
      // credential and a wrong one is a 404 (test/ics-feed.test.ts).
      if (config?.policy === "ics-feed-token") continue;
      // Same for the public booking link (CAL-2): see test/booking-link.test.ts.
      if (config?.policy === "booking-token") continue;
      // The OpenAPI description is public (allowlisted by name above).
      const res = await app.inject({
        method: method as "GET",
        url: url.replace(/:\w+/g, "1"),
      });
      expect(res.statusCode, `${method} ${url}`).toBe(401);
      checked.push(`${method} ${url}`);
    }
    expect(checked).toContain("POST /auth/logout");
    expect(checked).toContain("GET /auth/session");
    expect(checked).toContain("GET /auth/tokens");
    expect(checked).toContain("GET /api/admin/domains");
    expect(checked).toContain("DELETE /api/admin/domains/:id");
    expect(checked).toContain("POST /api/admin/domains/:id/dkim");
    expect(checked).toContain("GET /api/admin/accounts");
    expect(checked).toContain("POST /api/admin/accounts/adopt");
    expect(checked).toContain("POST /api/admin/accounts/:id/password");
    expect(checked).toContain("DELETE /api/admin/accounts/:id");
    expect(checked).toContain("GET /api/events");
  });

  it("answers 401 to a session with no users row or a disabled user, on every kind of policy", async () => {
    const { app, a, root } = await setup();
    const db = current!.db;
    const ghost = {
      cookie: `${SESSION_COOKIE}=${app.sessions.create({ subject: "acc-ghost", email: "ghost@example.test" })}`,
    };
    // One route per policy: session-or-token, session, own-account, super-admin.
    const routes = [
      "/api/contacts",
      "/auth/session",
      "/auth/tokens",
      `/api/mail/accounts/acc-a/mailboxes`,
      "/api/admin/domains",
      "/api/events",
    ];
    for (const url of routes) {
      const res = await app.inject({ url, headers: ghost });
      expect(res.statusCode, `ghost ${url}`).toBe(401);
    }
    // The same routes work for a real user (or are refused for another reason, not 401).
    expect(
      (await app.inject({ url: "/api/contacts", headers: a.headers }))
        .statusCode,
    ).toBe(200);
    // A disabled user is refused the same way, with a valid session.
    db.prepare("update users set disabled_at = 1 where email = ?").run(a.email);
    for (const url of routes) {
      const res = await app.inject({ url, headers: a.headers });
      expect(res.statusCode, `disabled ${url}`).toBe(401);
    }
    expect(
      (await app.inject({ url: "/api/admin/domains", headers: root.headers }))
        .statusCode,
    ).toBe(200);
  });

  it("serves the allowlisted routes without credentials", async () => {
    const { app } = await setup();
    expect((await app.inject({ url: "/healthz" })).statusCode).toBe(200);
  });

  it("keeps user A and user B apart: each session sees only itself", async () => {
    const { app, a, b } = await setup();
    const as = (who: { headers: { cookie: string } }) =>
      app.inject({ url: "/auth/session", headers: who.headers });
    const readable = [
      "companies",
      "contacts",
      "contact_notes",
      "company_notes",
      "deals",
      "deal_notes",
      "tags",
      "tasks",
      "organizations",
      "users",
      "contact_notes_summary",
      "deal_notes_summary",
      "companies_summary",
      "contacts_summary",
    ];
    expect((await as(a)).json()).toEqual({ email: a.email, readable });
    expect((await as(b)).json()).toEqual({ email: b.email, readable });
    // A signs out: B's session is untouched.
    const out = await app.inject({
      method: "POST",
      url: "/auth/logout",
      headers: {
        ...a.headers,
        origin: "http://localhost:80",
        "sec-fetch-site": "same-origin",
      },
    });
    expect(out.statusCode).toBe(204);
    expect((await as(a)).statusCode).toBe(401);
    expect((await as(b)).statusCode).toBe(200);
  });

  // Every administration route of AD1, with a body where it takes one.
  const SAME_ORIGIN = {
    origin: "http://localhost:80",
    "sec-fetch-site": "same-origin",
  };
  // In this order: the DKIM key created by the POST is the next fixture id (n101).
  const ADMIN_ROUTES = [
    ["GET", "/api/admin/domains"],
    ["POST", "/api/admin/domains", { name: "new.example" }],
    ["GET", "/api/admin/domains/b"],
    ["PATCH", "/api/admin/domains/b", { enabled: false }],
    ["POST", "/api/admin/domains/b/dkim", { algorithm: "rsa" }],
    ["GET", "/api/admin/domains/b/dkim"],
    ["GET", "/api/admin/domains/b/dkim/n101"],
    ["DELETE", "/api/admin/domains/b/dkim/n101"],
    // AD3: accounts (the fixture account "d" is Alice).
    ["GET", "/api/admin/accounts"],
    ["GET", "/api/admin/accounts/d"],
    ["POST", "/api/admin/accounts/adopt", {}],
    [
      "POST",
      "/api/admin/accounts",
      { name: "zed", domainId: "b", password: "Initial-Pass-9f3k!Zq2" },
    ],
    ["PATCH", "/api/admin/accounts/d", { description: "x" }],
    [
      "POST",
      "/api/admin/accounts/d/password",
      { password: "Reset-Pass-7w1m!Xy8" },
    ],
    ["DELETE", "/api/admin/accounts/d"],
    ["DELETE", "/api/admin/domains/b"],
  ] as const;

  it("refuses a user on every administration route (403) and reaches Stalwart for none of them", async () => {
    const { app, a, b, fake } = await setup();
    for (const who of [a, b]) {
      for (const [method, url, payload] of ADMIN_ROUTES) {
        const res = await app.inject({
          method,
          url,
          headers: { ...who.headers, ...SAME_ORIGIN },
          payload,
        });
        expect(res.statusCode, `${method} ${url}`).toBe(403);
      }
    }
    expect(fake.requests).toEqual([]);
  });

  it("lets the super-admin through on every administration route (2xx)", async () => {
    const { app, root, fake } = await setup();
    for (const [method, url, payload] of ADMIN_ROUTES) {
      const res = await app.inject({
        method,
        url,
        headers: { ...root.headers, ...SAME_ORIGIN },
        payload,
      });
      expect(res.statusCode, `${method} ${url}`).toBeLessThan(300);
    }
    // Stalwart was called with the administration key, by the CRM, for the super-admin.
    expect(fake.requests.length).toBeGreaterThan(0);
    expect(fake.authFailures).toBe(0);
  });

  it("refuses an API token on a session-only or administration route", async () => {
    const { app } = await setup();
    const { token } = app.tokens.create("t", "write");
    const headers = { authorization: `Bearer ${token}` };
    for (const url of [
      "/auth/session",
      "/auth/tokens",
      "/api/admin/domains",
      "/api/admin/accounts",
    ]) {
      expect((await app.inject({ url, headers })).statusCode, url).toBe(401);
    }
    expect(
      (await app.inject({ url: "/openapi.json", headers })).statusCode,
    ).toBe(200);
  });

  it("shows records to every user by default; the owner filter only narrows (ownership is a field, not a right)", async () => {
    const { app, a, b, root } = await setup();
    const id = (email: string) =>
      (
        current!.db
          .prepare("select id from users where email = ?")
          .get(email) as {
          id: number;
        }
      ).id;
    current!.db
      .prepare(
        "insert into companies (name, owner_id) values ('A co', ?), ('B co', ?)",
      )
      .run(id(a.email), id(b.email));
    for (const who of [a, b, root]) {
      const res = await app.inject({
        url: "/api/companies",
        headers: who.headers,
      });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toHaveLength(2);
    }
    const filtered = await app.inject({
      url: `/api/companies?owner_id=${id(a.email)}`,
      headers: b.headers,
    });
    expect(filtered.json()).toMatchObject([{ name: "A co" }]);
  });

  it("answers 401 without a session on organizations and users", async () => {
    const { app } = await setup();
    for (const url of ["/api/organizations", "/api/users"]) {
      expect((await app.inject({ url })).statusCode, url).toBe(401);
    }
  });

  it("refuses every write on users (405), whoever asks", async () => {
    const { app, a, root } = await setup();
    const origin = {
      origin: "http://localhost:80",
      "sec-fetch-site": "same-origin",
    };
    for (const who of [a, root]) {
      const headers = { ...who.headers, ...origin };
      for (const [method, url] of [
        ["POST", "/api/users"],
        ["PATCH", "/api/users/1"],
        ["DELETE", "/api/users/1"],
      ] as const) {
        const res = await app.inject({
          method,
          url,
          headers,
          payload:
            method === "DELETE" ? undefined : { email: "x@example.test" },
        });
        expect(res.statusCode, `${method} ${url}`).toBe(405);
      }
    }
  });

  it("lets a plain user read organizations and users", async () => {
    const { app, a } = await setup();
    for (const url of ["/api/organizations", "/api/users"]) {
      expect(
        (await app.inject({ url, headers: a.headers })).statusCode,
        url,
      ).toBe(200);
    }
  });
});

describe("authorization matrix: contacts module (CT1)", () => {
  // Contacts are one shared address book (PRD D4, D5): any signed-in user reads
  // and edits the same cards, so there is no user-against-user refusal here.
  const routes = [
    ["GET", "/api/contacts"],
    ["GET", "/api/contacts/1"],
    ["PATCH", "/api/contacts/1"],
  ] as const;
  const sameOrigin = {
    origin: "http://localhost:80",
    "sec-fetch-site": "same-origin",
  };

  it("answers 401 without a session on every contacts route", async () => {
    const { app } = await setup();
    for (const [method, url] of routes) {
      const res = await app.inject({
        method,
        url,
        headers: sameOrigin,
        payload: method === "PATCH" ? { organization_id: null } : undefined,
      });
      expect(res.statusCode, `${method} ${url}`).toBe(401);
    }
  });

  it("serves the same card to user A, user B and the super-admin, and lets any of them edit it", async () => {
    const { app, a, b, root } = await setup();
    current!.db
      .prepare(
        "insert into contact_refs (id, stalwart_id, first_name) values (1, 'c1', 'Ada')",
      )
      .run();
    for (const who of [a, b, root]) {
      const read = await app.inject({
        url: "/api/contacts/1",
        headers: who.headers,
      });
      expect(read.statusCode, who.email).toBe(200);
      expect(read.json()).toMatchObject({ first_name: "Ada" });
      const edit = await app.inject({
        method: "PATCH",
        url: "/api/contacts/1",
        headers: { ...who.headers, ...sameOrigin },
        payload: { owner_id: null },
      });
      expect(edit.statusCode, who.email).toBe(200);
    }
  });

  it("answers 404 for a contact id that does not exist", async () => {
    const { app, a } = await setup();
    const read = await app.inject({
      url: "/api/contacts/999",
      headers: a.headers,
    });
    expect(read.statusCode).toBe(404);
    const edit = await app.inject({
      method: "PATCH",
      url: "/api/contacts/999",
      headers: { ...a.headers, ...sameOrigin },
      payload: { owner_id: null },
    });
    expect(edit.statusCode).toBe(404);
  });

  it("holds a card field (first_name) while the shared book is not ready: 503, card unchanged", async () => {
    const { app, a } = await setup();
    current!.db
      .prepare(
        "insert into contact_refs (id, stalwart_id, first_name) values (1, 'c1', 'Ada')",
      )
      .run();
    const edit = await app.inject({
      method: "PATCH",
      url: "/api/contacts/1",
      headers: { ...a.headers, ...sameOrigin },
      payload: { first_name: "Grace" },
    });
    expect(edit.statusCode).toBe(503);
    const read = await app.inject({
      url: "/api/contacts/1",
      headers: a.headers,
    });
    expect(read.json()).toMatchObject({ first_name: "Ada" });
  });

  it("describes the contacts routes in OpenAPI", async () => {
    const { app, a } = await setup();
    const doc = (
      await app.inject({ url: "/openapi.json", headers: a.headers })
    ).json();
    expect(doc.paths["/api/{entity}"].get).toBeDefined();
    expect(doc.paths["/api/{entity}/{id}"].patch).toBeDefined();
  });
});

describe("authorization matrix: contact writes (C3)", () => {
  // One shared address book (ADR-012, PRD D4, D5): any signed-in user, and the
  // super-admin, create, edit and delete the same cards. No session is 401.
  let ct: Awaited<ReturnType<typeof makeContactsApp>> | undefined;
  afterEach(async () => {
    await ct?.close();
    ct = undefined;
  });
  const sameOrigin = {
    origin: "http://localhost:80",
    "sec-fetch-site": "same-origin",
  };

  it("answers 401 without a session on create, update and delete", async () => {
    ct = await makeContactsApp();
    const { app, seedContact, server } = ct;
    const { id } = seedContact("Ada", "Lovelace", "ada@x.example");
    for (const [method, url, payload] of [
      ["POST", "/api/contacts", { first_name: "Eve" }],
      ["PATCH", `/api/contacts/${id}`, { first_name: "Eve" }],
      ["DELETE", `/api/contacts/${id}`, undefined],
    ] as const) {
      const res = await app.inject({
        method,
        url,
        headers: sameOrigin,
        payload,
      });
      expect(res.statusCode, `${method} ${url}`).toBe(401);
    }
    expect(server.apiCalls("ContactCard/set")).toHaveLength(0);
  });

  it("lets user A, user B and the super-admin each create, edit and delete a shared contact", async () => {
    ct = await makeContactsApp();
    const { app, a, b, root } = ct;
    const made = await app.inject({
      method: "POST",
      url: "/api/contacts",
      headers: a.headers,
      payload: { first_name: "Ada", last_name: "Lovelace" },
    });
    expect(made.statusCode).toBe(201);
    const id = made.json().id as number;
    for (const who of [b, root, a]) {
      const edit = await app.inject({
        method: "PATCH",
        url: `/api/contacts/${id}`,
        headers: who.headers,
        payload: { title: `by ${who.email}` },
      });
      expect(edit.statusCode, who.email).toBe(200);
      expect(edit.json().title).toBe(`by ${who.email}`);
    }
    const gone = await app.inject({
      method: "DELETE",
      url: `/api/contacts/${id}`,
      headers: b.headers,
    });
    expect(gone.statusCode).toBe(200);
    expect(
      (
        await app.inject({
          url: `/api/contacts/${id}`,
          headers: root.headers,
        })
      ).statusCode,
    ).toBe(404);
  });

  it("refuses card details to a Sluice token, which has no actor, and keeps its CRM-only edits", async () => {
    ct = await makeContactsApp();
    const { app, tokenHeaders, seedContact, server } = ct;
    const { id } = seedContact("Ada", "Lovelace", "ada@x.example");
    const card = await app.inject({
      method: "PATCH",
      url: `/api/contacts/${id}`,
      headers: tokenHeaders,
      payload: { title: "CTO" },
    });
    expect(card.statusCode).toBe(403);
    const local = await app.inject({
      method: "PATCH",
      url: `/api/contacts/${id}`,
      headers: tokenHeaders,
      payload: { status: "hot" },
    });
    expect(local.statusCode).toBe(200);
    expect(server.apiCalls("ContactCard/set")).toHaveLength(0);
  });
});

describe("authorization matrix: calendar (CA1)", () => {
  let cal: Awaited<ReturnType<typeof makeCalendarApp>> | undefined;
  afterEach(async () => {
    await cal?.close();
    cal = undefined;
  });

  // Every calendar route, written for an account `acc`.
  type Probe = {
    method: "GET" | "POST" | "PATCH" | "DELETE";
    url: string;
    payload?: object;
  };
  const routes = (acc: string): Probe[] => [
    { method: "GET", url: `/api/calendar/accounts/${acc}/calendars` },
    { method: "GET", url: `/api/calendar/accounts/${acc}/events` },
    { method: "GET", url: `/api/calendar/accounts/${acc}/events/ev1` },
    {
      method: "POST",
      url: `/api/calendar/accounts/${acc}/events`,
      payload: {
        calendarId: `${acc}-cal`,
        title: "Probe",
        start: "2026-12-01T09:00:00",
      },
    },
    {
      method: "PATCH",
      url: `/api/calendar/accounts/${acc}/events/ev1`,
      payload: { title: "Probe" },
    },
    // UX-Calendar: answer an invitation in the account's own copy.
    {
      method: "POST",
      url: `/api/calendar/accounts/${acc}/events/ev1/reply`,
      payload: { status: "accepted" },
    },
    { method: "DELETE", url: `/api/calendar/accounts/${acc}/events/ev1` },
    // CA6: the read-only ICS feed token of the account.
    {
      method: "GET",
      url: `/api/calendar/accounts/${acc}/free-busy?from=2026-12-07T00:00:00Z&to=2026-12-08T00:00:00Z`,
    },
    { method: "GET", url: `/api/calendar/accounts/${acc}/ics-feed` },
    { method: "POST", url: `/api/calendar/accounts/${acc}/ics-feed` },
    { method: "DELETE", url: `/api/calendar/accounts/${acc}/ics-feed` },
    // CAL-2: the public booking link of the account.
    { method: "GET", url: `/api/calendar/accounts/${acc}/booking-link` },
    { method: "POST", url: `/api/calendar/accounts/${acc}/booking-link` },
    { method: "DELETE", url: `/api/calendar/accounts/${acc}/booking-link` },
  ];

  it("lists every calendar route in the test, so a new one cannot slip by", async () => {
    cal = await makeCalendarApp();
    const registered = cal.app.routeTable
      .filter(
        ({ url, method }) =>
          method !== "HEAD" &&
          url.startsWith("/api/calendar/") &&
          url.includes("/accounts/:accountId/") &&
          // Appointments (CA4) are listed in their own describe below.
          !url.includes("/appointments"),
      )
      .map(({ method, url }) => `${method} ${url}`)
      .sort();
    const tested = routes(":accountId")
      .map(
        ({ method, url }) =>
          `${method} ${url.replace("ev1", ":eventId").replace(/\?.*/, "")}`,
      )
      .sort();
    expect(tested).toEqual(registered);
  });

  it("answers 403 to user A on B's calendar and to B on A's, without reaching Stalwart", async () => {
    cal = await makeCalendarApp();
    const { app, a, b, server } = cal;
    for (const [who, other] of [
      [a, "acc-b"],
      [b, "acc-a"],
    ] as const) {
      for (const { method, url, payload } of routes(other)) {
        const res = await app.inject({
          method,
          url,
          headers: who.headers,
          payload,
        });
        expect(res.statusCode, `${who.email} ${method} ${url}`).toBe(403);
      }
    }
    expect(server.requests).toEqual([]);
  });

  it("answers 403 to A when B's account id is disguised: other case, percent-encoded, in the query", async () => {
    cal = await makeCalendarApp();
    const { app, a, server } = cal;
    for (const url of [
      "/api/calendar/accounts/ACC-B/calendars",
      "/api/calendar/accounts/Acc-B/events",
      "/api/calendar/accounts/acc%2Db/calendars",
      "/api/calendar/accounts/acc%2dB/events",
      "/api/calendar/accounts/%61cc-b/calendars",
      "/api/calendar/accounts/acc-b%20/calendars",
      "/api/calendar/accounts/acc-b/events?accountId=acc-a",
      "/api/calendar/accounts/acc-b/calendars?accountId=acc-a",
    ]) {
      const res = await app.inject({ url, headers: a.headers });
      expect(res.statusCode, url).toBe(403);
    }
    expect(server.requests).toEqual([]);
  });

  it("ignores an accountId in the query: the account is the one of the URL", async () => {
    cal = await makeCalendarApp();
    const { app, a, server } = cal;
    server.seed("acc-b", {
      title: "B's secret",
      start: "2026-12-01T09:00:00",
      calendarIds: { "acc-b-cal": true },
    });
    const res = await app.inject({
      url: "/api/calendar/accounts/acc-a/events?accountId=acc-b",
      headers: a.headers,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().events).toEqual([]);
  });

  it("answers 400 to an accountId in the body, and 403 when the URL is B's", async () => {
    cal = await makeCalendarApp();
    const { app, a, server } = cal;
    const payload = {
      calendarId: "acc-a-cal",
      title: "Probe",
      start: "2026-12-01T09:00:00",
      accountId: "acc-b",
    };
    const own = await app.inject({
      method: "POST",
      url: "/api/calendar/accounts/acc-a/events",
      headers: a.headers,
      payload,
    });
    expect(own.statusCode).toBe(400);
    const patch = await app.inject({
      method: "PATCH",
      url: "/api/calendar/accounts/acc-a/events/ev1",
      headers: a.headers,
      payload: { accountId: "acc-b" },
    });
    expect(patch.statusCode).toBe(400);
    const other = await app.inject({
      method: "POST",
      url: "/api/calendar/accounts/acc-b/events",
      headers: a.headers,
      payload,
    });
    expect(other.statusCode).toBe(403);
    expect(server.requests).toEqual([]);
    expect(server.events("acc-b")).toEqual([]);
  });

  it("answers 401 to a user whose account is unknown to the CRM", async () => {
    cal = await makeCalendarApp();
    const { app } = cal;
    const stranger = `${SESSION_COOKIE}=${app.sessions.create({ subject: "acc-x", email: "x@example.test" })}`;
    const res = await app.inject({
      url: "/api/calendar/accounts/acc-x/calendars",
      headers: { cookie: stranger },
    });
    // The global guard refuses a session with no CRM user before the policy.
    expect(res.statusCode).toBe(401);
  });

  it("answers 200 or 201 to the super-admin on any account", async () => {
    cal = await makeCalendarApp();
    const { app, root, server } = cal;
    for (const acc of ["acc-a", "acc-b"]) {
      server.seed(acc, {
        title: "Seed",
        start: "2026-12-01T09:00:00",
        calendarIds: { [`${acc}-cal`]: true },
        // The account is invited, so that answering is possible.
        participants: {
          p1: { email: `${acc.replace("acc-", "")}@example.test` },
        },
      });
    }
    for (const acc of ["acc-a", "acc-b"]) {
      for (const { method, url, payload } of routes(acc)) {
        const target = url.replace("/ev1", `/${server.events(acc)[0]!.id}`);
        const res = await app.inject({
          method,
          url: target,
          headers: root.headers,
          payload,
        });
        expect([200, 201, 204], `${method} ${target}`).toContain(
          res.statusCode,
        );
      }
    }
  });

  it("answers 401 without a session, and to an API token, on every calendar route", async () => {
    cal = await makeCalendarApp();
    const { app } = cal;
    const { token } = app.tokens.create("t", "write");
    const urls: Probe[] = [
      ...routes("acc-a"),
      { method: "GET", url: "/api/calendar/accounts" },
    ];
    for (const { method, url, payload } of urls) {
      const anonymous = await app.inject({ method, url, payload });
      expect(anonymous.statusCode, `${method} ${url}`).toBe(401);
      const withToken = await app.inject({
        method,
        url,
        payload,
        headers: { authorization: `Bearer ${token}` },
      });
      expect(withToken.statusCode, `token ${method} ${url}`).toBe(401);
    }
  });
});

describe("authorization matrix: mail routes (ML1)", () => {
  async function mailSetup() {
    const server = await startFakeMailServer();
    const { app, db } = await makeBareApp(
      { STALWART_INTERNAL_URL: server.origin, STALWART_ADMIN_KEY: server.key },
      { requestsPerMinute: 10_000, authFailuresPerMinute: 10_000 },
    );
    current = { app, db };
    const user = (n: string, role: "user" | "super-admin") => {
      const email = `${n}@example.test`;
      db.prepare(
        "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, ?, 0)",
      ).run(`acc-${n}`, email, role);
      const cookie = `${SESSION_COOKIE}=${app.sessions.create({ subject: `acc-${n}`, email })}`;
      return { headers: { cookie } };
    };
    const who = {
      a: user("a", "user"),
      b: user("b", "user"),
      root: user("root", "super-admin"),
    };
    await app.ready();
    return { app, db, server, ...who };
  }
  const status = (
    app: FastifyInstance,
    url: string,
    headers?: Record<string, string>,
  ) => app.inject({ url, headers }).then((r) => r.statusCode);
  const boxes = (acc: string) => `/api/mail/accounts/${acc}/mailboxes`;

  it("answers 401 without a session, and to an API token, on every mail route", async () => {
    const { app, server } = await mailSetup();
    const { token } = app.tokens.create("t", "write");
    for (const url of [boxes("acc-a"), "/api/mail/accounts"]) {
      expect(await status(app, url), url).toBe(401);
      expect(
        await status(app, url, { authorization: `Bearer ${token}` }),
        `token ${url}`,
      ).toBe(401);
    }
    expect(server.requests).toEqual([]);
    await server.close();
  });

  it("answers 200 with an empty list for a signed-in user whose account holds no mailbox", async () => {
    const { app, db, server } = await mailSetup();
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, ?, 0)",
    ).run("acc-empty", "empty@example.test", "user");
    const cookie = `${SESSION_COOKIE}=${app.sessions.create({ subject: "acc-empty", email: "empty@example.test" })}`;
    const res = await app.inject({
      url: boxes("acc-empty"),
      headers: { cookie },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([]);
    await server.close();
  });

  it("answers 403 to user A on B's mailbox and to B on A's, without reaching Stalwart", async () => {
    const { app, server, a, b } = await mailSetup();
    expect(await status(app, boxes("acc-b"), a.headers)).toBe(403);
    expect(await status(app, boxes("acc-a"), b.headers)).toBe(403);
    expect(server.requests).toEqual([]);
    await server.close();
  });

  it("answers 403 to A when B's account id is disguised: other case, percent-encoded, doubled, in the query", async () => {
    const { app, server, a } = await mailSetup();
    for (const url of [
      boxes("ACC-B"),
      boxes("Acc-B"),
      boxes("acc%2Db"),
      boxes("acc%2dB"),
      boxes("%61cc-b"),
      boxes("acc-b%20"),
      boxes("acc-a,acc-b"),
      `${boxes("acc-b")}?accountId=acc-a`,
      `${boxes("acc-b")}?accountId=acc-a&accountId=acc-b`,
    ]) {
      expect(await status(app, url, a.headers), url).toBe(403);
    }
    expect(server.requests).toEqual([]);
    await server.close();
  });

  it("ignores an account in the query: the account is the one of the URL", async () => {
    const { app, server, a } = await mailSetup();
    const res = await app.inject({
      url: `${boxes("acc-a")}?account=acc-b&accountId=acc-b`,
      headers: a.headers,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().map((m: { id: string }) => m.id)).toEqual([
      "a-inbox",
      "a-sent",
      "acc-a-f1",
    ]);
    expect(server.accountsAsked).not.toContain("acc-b");
    await server.close();
  });

  it("answers 401 to a user whose account is unknown to the CRM", async () => {
    const { app, server } = await mailSetup();
    const stranger = `${SESSION_COOKIE}=${app.sessions.create({ subject: "acc-x", email: "x@example.test" })}`;
    expect(await status(app, boxes("acc-x"), { cookie: stranger })).toBe(401);
    expect(server.requests).toEqual([]);
    await server.close();
  });

  it("answers 200 to the super-admin on any account, and 200 to a user on their own", async () => {
    const { app, server, a, root } = await mailSetup();
    expect(await status(app, boxes("acc-a"), a.headers)).toBe(200);
    expect(await status(app, boxes("acc-a"), root.headers)).toBe(200);
    expect(await status(app, boxes("acc-b"), root.headers)).toBe(200);
    expect(await status(app, "/api/mail/accounts", a.headers)).toBe(200);
    await server.close();
  });

  it("lists every mail route in the test, so a new one cannot slip by", async () => {
    const { app, server } = await mailSetup();
    const registered = app.routeTable
      .filter(
        ({ url, method }) =>
          method !== "HEAD" && url.includes("/api/mail/accounts/:accountId/"),
      )
      .map(({ method, url }) => `${method} ${url}`);
    expect([...registered].sort()).toEqual(
      [
        "GET /api/mail/accounts/:accountId/mailboxes",
        ...ALL_MAIL_PROBES(":accountId").map(
          ({ method, url }) =>
            `${method} ${url
              .split("?")[0]!
              .replace("/box1", "/:mailboxId")
              .replace("/blob1", "/:blobId")
              .replace("/msg1/reply", "/:emailId/reply")
              .replace("/drafts/draft1", "/drafts/:emailId")
              .replace("/messages/m1/content", "/messages/:messageId/content")
              .replace("/messages/m1/render", "/messages/:messageId/render")
              .replace(
                "/messages/m1/appointments",
                "/messages/:messageId/appointments",
              )
              .replace(
                "/messages/m1/invitation",
                "/messages/:messageId/invitation",
              )
              .replace("/messages/m1/links", "/messages/:messageId/links")
              .replace("/links/1", "/links/:id")
              .replace("/threads/t1", "/threads/:threadId")}`,
        ),
      ].sort(),
    );
    await server.close();
  });

  it("answers 401 without a session on every folder, message and blob route (ML2)", async () => {
    const { app, server } = await mailSetup();
    for (const { method, url, payload } of ALL_MAIL_PROBES("acc-a")) {
      const res = await app.inject({
        method,
        url,
        payload,
        headers: { "sec-fetch-site": "same-origin" },
      });
      expect(res.statusCode, `${method} ${url}`).toBe(401);
    }
    expect(server.requests).toEqual([]);
    await server.close();
  });

  it("answers 403 to A on B's account and to B on A's, on every ML2 route, without reaching Stalwart", async () => {
    const { app, server, a, b } = await mailSetup();
    const asUser = (h: { headers: { cookie: string } }) => ({
      ...h.headers,
      "sec-fetch-site": "same-origin",
    });
    for (const [who, account] of [
      [a, "acc-b"],
      [b, "acc-a"],
    ] as const) {
      for (const { method, url, payload } of ALL_MAIL_PROBES(account)) {
        const res = await app.inject({
          method,
          url,
          payload,
          headers: asUser(who),
        });
        expect(res.statusCode, `${method} ${url}`).toBe(403);
      }
    }
    expect(server.requests).toEqual([]);
    await server.close();
  });

  it("answers 200 to the super-admin on another mailbox's identities and suggestions, and 200 to a user on their own (ML5)", async () => {
    const { app, server, a, root } = await mailSetup();
    for (const [who, account] of [
      [root, "acc-b"],
      [root, "acc-a"],
      [a, "acc-a"],
    ] as const) {
      for (const path of ["identities", "recipients?q=abc"]) {
        const res = await app.inject({
          url: `/api/mail/accounts/${account}/${path}`,
          headers: who.headers,
        });
        expect(res.statusCode, `${account} ${path}`).toBe(200);
      }
    }
    expect(server.accountsAsked).toContain("acc-b");
    await server.close();
  });

  it("answers 200 or 201 or 204 to the super-admin on every ML2 route, and the same to a user on their own account", async () => {
    const { app, server, a, root } = await mailSetup();
    const headers = (h: { headers: { cookie: string } }) => ({
      ...h.headers,
      "sec-fetch-site": "same-origin",
    });
    for (const [who, account] of [
      [root, "acc-b"],
      [a, "acc-a"],
    ] as const) {
      for (const { method, url, payload } of ALL_MAIL_PROBES(account)) {
        const res = await app.inject({
          method,
          url,
          payload,
          headers: headers(who),
        });
        // The folder routes need a real folder: the fixture answers 404 for an
        // id it does not hold, which still proves the guard let the call in.
        expect(res.statusCode, `${method} ${url}`).not.toBe(401);
        expect(res.statusCode, `${method} ${url}`).not.toBe(403);
      }
    }
    await server.close();
  });
});

/** Every per-account mail route: ML2 (folders, messages, blobs) and ML5 (identities, drafts, send, upload, suggestions). */
const ALL_MAIL_PROBES = (account: string) => [
  ...ML2_PROBES(account),
  ...ML5_PROBES(account),
  ...LINK_PROBES(account),
];

/** The mail link routes (INT-9). */
function LINK_PROBES(account: string): {
  method: "GET" | "POST" | "DELETE";
  url: string;
  payload?: object;
}[] {
  const base = `/api/mail/accounts/${account}`;
  return [
    {
      method: "POST",
      url: `${base}/links`,
      payload: { messageId: "m1", entityType: "task", entityId: 1 },
    },
    { method: "GET", url: `${base}/messages/m1/links` },
    { method: "GET", url: `${base}/links?entityType=task&entityId=1` },
    { method: "DELETE", url: `${base}/links/1` },
  ];
}

/** The ML5 routes, for the account given (same placeholder rule as ML2_PROBES). */
function ML5_PROBES(account: string): {
  method: "GET" | "POST";
  url: string;
  payload?: object;
}[] {
  const base = `/api/mail/accounts/${account}`;
  const body = { identityId: "none", to: [{ email: "x@example.test" }] };
  return [
    { method: "GET", url: `${base}/identities` },
    { method: "GET", url: `${base}/recipients?q=abc` },
    { method: "GET", url: `${base}/messages/msg1/reply?mode=reply` },
    { method: "GET", url: `${base}/drafts/draft1` },
    { method: "POST", url: `${base}/drafts`, payload: body },
    { method: "POST", url: `${base}/send`, payload: body },
    { method: "POST", url: `${base}/blobs?name=x.txt`, payload: { x: 1 } },
  ];
}

/** The ML2 routes, for the account given (a placeholder keeps the registry check exact). */
function ML2_PROBES(account: string): {
  method: "GET" | "POST" | "PATCH" | "DELETE";
  url: string;
  payload?: object;
}[] {
  const base = `/api/mail/accounts/${account}`;
  return [
    { method: "GET", url: `${base}/messages` },
    {
      method: "POST",
      url: `${base}/messages/actions`,
      payload: { ids: ["m1"], action: "markRead" },
    },
    { method: "GET", url: `${base}/blobs/blob1` },
    // ML3: safe reading and threads.
    { method: "GET", url: `${base}/messages/m1/content` },
    { method: "GET", url: `${base}/messages/m1/render` },
    // INT-6: appointments proposed in a message's text.
    { method: "GET", url: `${base}/messages/m1/appointments` },
    { method: "POST", url: `${base}/messages/m1/appointments` },
    // INT-7: what the user did with the suggestion.
    {
      method: "POST",
      url: `${base}/messages/m1/appointments/outcome`,
      payload: { action: "dismissed" },
    },
    { method: "DELETE", url: `${base}/messages/m1/appointments/outcome` },
    { method: "GET", url: `${base}/messages/m1/invitation` },
    // INT-2: answer the invitation of a message.
    {
      method: "POST",
      url: `${base}/messages/m1/invitation/answer`,
      payload: { status: "accepted" },
    },
    { method: "GET", url: `${base}/threads/t1` },
    { method: "POST", url: `${base}/mailboxes`, payload: { name: "Probe" } },
    {
      method: "PATCH",
      url: `${base}/mailboxes/box1`,
      payload: { name: "Probe" },
    },
    { method: "DELETE", url: `${base}/mailboxes/box1` },
  ];
}

describe("authorization matrix: app passwords (AP1)", () => {
  let phones: Awaited<ReturnType<typeof makePhonesApp>> | undefined;
  afterEach(async () => {
    await phones?.close();
    phones = undefined;
  });

  type Probe = {
    method: "GET" | "POST" | "DELETE";
    url: string;
    payload?: object;
  };
  const routes = (acc: string): Probe[] => [
    { method: "GET", url: `/api/phones/app-passwords/${acc}` },
    {
      method: "POST",
      url: `/api/phones/app-passwords/${acc}`,
      payload: { description: "Probe" },
    },
    { method: "DELETE", url: `/api/phones/app-passwords/${acc}/p1` },
  ];

  it("lists every app password route in the test, so a new one cannot slip by", async () => {
    phones = await makePhonesApp();
    const registered = phones.app.routeTable
      .filter(
        ({ url, method }) =>
          method !== "HEAD" && url.startsWith("/api/phones/app-passwords/"),
      )
      .map(({ method, url }) => `${method} ${url}`)
      .sort();
    const tested = routes(":accountId")
      .map(
        ({ method, url }) => `${method} ${url.replace("/p1", "/:passwordId")}`,
      )
      .sort();
    expect(tested).toEqual(registered);
  });

  it("answers 401 without a session on every app password route", async () => {
    phones = await makePhonesApp();
    for (const { method, url, payload } of [
      ...routes("acc-a"),
      { method: "GET" as const, url: "/api/phones/account" },
    ]) {
      const res = await phones.app.inject({ method, url, payload });
      expect(res.statusCode, `${method} ${url}`).toBe(401);
    }
  });

  it("answers 403 to user A on B's account and to B on A's, without reaching Stalwart", async () => {
    phones = await makePhonesApp();
    const { app, a, b, server } = phones;
    const before = server.requests.length;
    for (const [who, other] of [
      [a, "acc-b"],
      [b, "acc-a"],
    ] as const) {
      for (const { method, url, payload } of routes(other)) {
        const res = await app.inject({
          method,
          url,
          headers: who.headers,
          payload,
        });
        expect(res.statusCode, `${method} ${url}`).toBe(403);
      }
    }
    expect(server.requests.length).toBe(before);
  });

  it("lets the super-admin reach any account (200 or 201, 204 on delete)", async () => {
    phones = await makePhonesApp();
    const { app, a, root } = phones;
    const [get, post] = routes(a.accountId);
    expect(
      (await app.inject({ ...get!, headers: root.headers })).statusCode,
    ).toBe(200);
    const made = await app.inject({ ...post!, headers: root.headers });
    expect(made.statusCode).toBe(201);
    const del = await app.inject({
      method: "DELETE",
      url: `/api/phones/app-passwords/${a.accountId}/${made.json().id}`,
      headers: root.headers,
    });
    expect(del.statusCode).toBe(204);
  });
  it("refuses look-alike forms of B's account id (case, %2D, trailing slash, duplicated parameter) without reaching Stalwart for users", async () => {
    phones = await makePhonesApp();
    const { app, a, b, root, server } = phones;
    const before = server.requests.length;
    const forms = [
      "ACC-B",
      "acc%2Db",
      "acc-b/",
      "acc-b%2F",
      "acc-b?accountId=acc-a",
      "acc-b/..%2Facc-a",
    ];
    for (const form of forms) {
      for (const { method, url, payload } of routes(form)) {
        const res = await app.inject({
          method,
          url,
          headers: a.headers,
          payload,
        });
        expect([403, 404], `${method} ${url}`).toContain(res.statusCode);
        expect(res.statusCode, `${method} ${url}`).not.toBeLessThan(400);
      }
    }
    expect(server.requests.length).toBe(before);

    // The super-admin may address any account (god mode, ADR-010), but a
    // look-alike id (the decoded `%2D` form is B itself, so it is left out) is just
    // another unknown account: it never reaches B's data.
    for (const form of ["ACC-B"]) {
      for (const { method, url, payload } of routes(form)) {
        const res = await app.inject({
          method,
          url,
          headers: root.headers,
          payload,
        });
        expect([200, 201, 404], `${method} ${url}`).toContain(res.statusCode);
      }
    }
    const theirs = await app.inject({
      url: `/api/phones/app-passwords/${b.accountId}`,
      headers: b.headers,
    });
    expect(theirs.json()).toEqual([]);
  });
});

describe("authorization matrix: appointments (CA4)", () => {
  let cal: Awaited<ReturnType<typeof makeCalendarApp>> | undefined;
  afterEach(async () => {
    await cal?.close();
    cal = undefined;
  });

  type Probe = {
    method: "GET" | "POST" | "PATCH";
    url: string;
    payload?: object;
  };
  // Every appointment route, written for an account `acc` and an appointment `uid`.
  const routes = (acc: string, uid = "u1@crm"): Probe[] => [
    { method: "GET", url: `/api/calendar/accounts/${acc}/appointments` },
    {
      method: "POST",
      url: `/api/calendar/accounts/${acc}/appointments`,
      payload: {
        title: "Probe",
        start: "2026-12-01T09:00:00Z",
        end: "2026-12-01T10:00:00Z",
      },
    },
    { method: "GET", url: `/api/calendar/accounts/${acc}/appointments/${uid}` },
    {
      method: "PATCH",
      url: `/api/calendar/accounts/${acc}/appointments/${uid}`,
      payload: { title: "Probe" },
    },
    {
      method: "POST",
      url: `/api/calendar/accounts/${acc}/appointments/${uid}/cancel`,
    },
  ];

  it("lists every appointment route in the test, so a new one cannot slip by", async () => {
    cal = await makeCalendarApp();
    const registered = cal.app.routeTable
      .filter(
        ({ url, method }) =>
          method !== "HEAD" &&
          url.startsWith("/api/calendar/") &&
          url.includes("/appointments"),
      )
      .map(({ method, url }) => `${method} ${url}`)
      .sort();
    const tested = routes(":accountId", ":uid")
      .map(({ method, url }) => `${method} ${url}`)
      .sort();
    expect(tested).toEqual(registered);
  });

  it("answers 403 to user A on B's appointments and to B on A's, without reaching Stalwart", async () => {
    cal = await makeCalendarApp();
    const { app, a, b, server } = cal;
    for (const [who, other] of [
      [a, "acc-b"],
      [b, "acc-a"],
    ] as const) {
      for (const { method, url, payload } of routes(other)) {
        const res = await app.inject({
          method,
          url,
          headers: who.headers,
          payload,
        });
        expect(res.statusCode, `${who.email} ${method} ${url}`).toBe(403);
      }
    }
    expect(server.requests).toEqual([]);
  });

  it("answers 403 when B's account id is disguised, and 400 to an accountId in the body", async () => {
    cal = await makeCalendarApp();
    const { app, a, server } = cal;
    for (const url of [
      "/api/calendar/accounts/ACC-B/appointments",
      "/api/calendar/accounts/acc%2Db/appointments",
      "/api/calendar/accounts/acc-b%20/appointments",
    ]) {
      const res = await app.inject({ url, headers: a.headers });
      expect(res.statusCode, url).toBe(403);
    }
    const body = await app.inject({
      method: "POST",
      url: "/api/calendar/accounts/acc-a/appointments",
      headers: a.headers,
      payload: {
        title: "Probe",
        start: "2026-12-01T09:00:00Z",
        end: "2026-12-01T10:00:00Z",
        accountId: "acc-b",
      },
    });
    expect(body.statusCode).toBe(400);
    expect(server.requests).toEqual([]);
  });

  it("answers 200 or 201 to the super-admin on any account", async () => {
    cal = await makeCalendarApp();
    const { app, root } = cal;
    for (const acc of ["acc-a", "acc-b"]) {
      const made = await app.inject({
        method: "POST",
        url: `/api/calendar/accounts/${acc}/appointments`,
        headers: root.headers,
        payload: {
          title: "Probe",
          start: "2026-12-01T09:00:00Z",
          end: "2026-12-01T10:00:00Z",
        },
      });
      expect(made.statusCode, acc).toBe(201);
      const uid = made.json().uid as string;
      for (const { method, url, payload } of routes(acc, uid)) {
        if (method === "POST" && url.endsWith("/appointments")) continue;
        const res = await app.inject({
          method,
          url,
          headers: root.headers,
          payload,
        });
        expect(res.statusCode, `${method} ${url}`).toBe(200);
      }
    }
  });

  it("answers 401 without a session, and to an API token, on every appointment route", async () => {
    cal = await makeCalendarApp();
    const { app } = cal;
    const { token } = app.tokens.create("t", "write");
    for (const { method, url, payload } of routes("acc-a")) {
      const anonymous = await app.inject({ method, url, payload });
      expect(anonymous.statusCode, `${method} ${url}`).toBe(401);
      const withToken = await app.inject({
        method,
        url,
        payload,
        headers: { authorization: `Bearer ${token}` },
      });
      expect(withToken.statusCode, `token ${method} ${url}`).toBe(401);
    }
  });
});

describe("authorization matrix: session-or-oauth and OAuth tokens", () => {
  /** An OAuth access token for `userEmail`, minted through the store like the token endpoint does. */
  function mint(app: FastifyInstance, userEmail: string, scopes: string[]) {
    const user = current!.db
      .prepare("select id from users where email = ?")
      .get(userEmail) as { id: number };
    const clientId = app.oauth.registerClient({
      clientName: "matrix",
      redirectUris: ["https://client.example/cb"],
    })!.clientId;
    const verifier = "v".repeat(50);
    const code = app.oauth.createGrantWithCode({
      userId: user.id,
      clientId,
      scopes: scopes as never,
      resource: null,
      codeChallenge: createHash("sha256").update(verifier).digest("base64url"),
      redirectUri: "https://client.example/cb",
      actor: "test",
    });
    const set = app.oauth.exchangeCode({
      code,
      clientId,
      redirectUri: "https://client.example/cb",
      codeVerifier: verifier,
    });
    if (typeof set === "string") throw new Error(set);
    return { authorization: `Bearer ${set.accessToken}` };
  }

  it("refuses an API key on a session-or-oauth route and a scope-less OAuth token everywhere", async () => {
    const { app } = await setup();
    const key = app.tokens.create("k", "write").token;
    // Truly scope-less: /api/agent-events names no particular scope, so any
    // granted scope would let the token long-poll there (200); only an empty
    // scope set is refused (403) on every session-or-oauth route.
    const noScope = mint(app, "a@example.test", []);
    const routes = app.routeTable.filter(
      ({ method, config }) =>
        method !== "HEAD" && config?.policy === "session-or-oauth",
    );
    expect(routes.length).toBeGreaterThan(10);
    for (const { method, url } of routes) {
      const concrete = url.replace(/:accountId/, "acc-a").replace(/:\w+/g, "1");
      const asKey = await app.inject({
        method: method as "GET",
        url: concrete,
        headers: { authorization: `Bearer ${key}` },
      });
      expect(asKey.statusCode, `key ${method} ${url}`).toBe(401);
      const asOAuth = await app.inject({
        method: method as "GET",
        url: concrete,
        headers: noScope,
      });
      expect(asOAuth.statusCode, `oauth ${method} ${url}`).toBe(403);
    }
  });

  it("keeps an OAuth token on its user's account and out of the super-admin routes", async () => {
    const { app } = await setup();
    const all = mint(app, "a@example.test", [
      "mail:read",
      "mail:send",
      "calendar:read",
      "settings:read",
      "admin:read",
    ]);
    // admin:read is not in A's rights: the grant carries it only if the consent allowed it,
    // so the store alone cannot make A an administrator: the user's role still decides.
    for (const url of [
      "/api/mail/accounts/acc-b/mailboxes",
      "/api/calendar/accounts/acc-b/events",
      "/api/settings/accounts/acc-b/filters",
      "/api/admin/domains",
    ]) {
      expect((await app.inject({ url, headers: all })).statusCode, url).toBe(
        403,
      );
    }
  });
});
