import { expect, test } from "@playwright/test";
import { account, actors, anonymous, markStalwartLog } from "./support.ts";

// The authorization matrix of A3, run through the HTTP surface of the running
// image. The route list is the one the image publishes in /openapi.json, so a
// route added later is probed without touching this file. The server's own
// test (server/test/authz-matrix.test.ts) holds the same rules against the app
// in memory; this one proves them on the built image, through its guard,
// cookies and proxy settings.

const people = actors();
const A = account("a").id;
const B = account("b").id;

type Operation = { method: string; path: string; security: unknown };
const METHODS = ["get", "post", "put", "patch", "delete"];

let operations: Operation[] = [];
test.beforeAll(async () => {
  const answer = await people.root.get("/openapi.json");
  expect(answer.status).toBe(200);
  const spec = answer.json<{
    paths: Record<string, Record<string, { security?: unknown }>>;
  }>();
  operations = Object.entries(spec.paths).flatMap(([path, item]) =>
    Object.entries(item)
      .filter(([method]) => METHODS.includes(method))
      .map(([method, op]) => ({
        method: method.toUpperCase(),
        path,
        security: op.security,
      })),
  );
});

// The two booking routes are public by design: the secret token in the URL is
// the credential (CAL-2). Any other token answers 404, never data.
const PUBLIC = [
  "GET /api/booking/{token}",
  "GET /api/feeds/ics/{token}/calendar.ics",
  "GET /healthz",
  "GET /openapi.json",
  "POST /api/auth/login",
  "POST /api/booking/{token}/book",
];
// The front's own page: served to anyone so the login page can load. It is a
// static file, never data (static.ts marks it public). The published OpenAPI
// lists it with the default security, which is not what the image does.
const FRONT = "GET /";
const key = (o: Operation) => `${o.method} ${o.path}`;
const isPublic = (o: Operation) => PUBLIC.includes(key(o)) || key(o) === FRONT;
const isAdmin = (o: Operation) => o.path.startsWith("/api/admin/");
const isAccountScoped = (o: Operation) => o.path.includes("{accountId}");
const sessionOnly = (o: Operation) =>
  JSON.stringify(o.security) === JSON.stringify([{ cookieAuth: [] }]);

/** The path with every parameter filled in. */
const concrete = (path: string, values: Record<string, string> = {}) =>
  path.replace(/\{(\w+)\}/g, (_m, name: string) => values[name] ?? "1");

test("the image publishes every route it serves, with exactly six public ones", async () => {
  expect(operations.length).toBeGreaterThan(90);
  const open = operations.filter(
    (o) => Array.isArray(o.security) && o.security.length === 0,
  );
  expect(open.map(key).sort()).toEqual(PUBLIC);
});

test("the front's page is served without a session and holds no data", async () => {
  const answer = await anonymous.get("/");
  expect(answer.status).toBe(200);
  expect(answer.headers.get("content-type")).toContain("text/html");
  expect(answer.text).not.toContain("@example.test");
});

test("every route that is not public answers 401 without a session", async () => {
  const guarded = operations.filter((o) => !isPublic(o));
  expect(guarded.length).toBeGreaterThan(90);
  for (const op of guarded) {
    const answer = await anonymous.call(op.method, concrete(op.path));
    expect(answer.status, key(op)).toBe(401);
  }
});

test("the ICS feed has no session: a wrong token is a 404", async () => {
  const answer = await anonymous.get("/api/feeds/ics/not-a-token/calendar.ics");
  expect(answer.status).toBe(404);
});

test("the booking routes answer 404 for an unknown token, never data", async () => {
  const slots = await anonymous.get("/api/booking/bk_unknown");
  expect(slots.status).toBe(404);
  const book = await anonymous.call("POST", "/api/booking/bk_unknown/book");
  expect(book.status).toBe(404);
});

test("a route the image does not have is refused or absent, never served", async () => {
  const answer = await anonymous.get("/api/forgotten/route");
  expect([401, 404]).toContain(answer.status);
});

test("a user gets 403 on every administration route, and Stalwart is not asked", async () => {
  const admin = operations.filter(isAdmin);
  expect(admin.length).toBeGreaterThanOrEqual(14);
  const { since } = await markStalwartLog();
  for (const who of [people.a, people.b]) {
    for (const op of admin) {
      const answer = await who.call(op.method, concrete(op.path));
      expect(answer.status, key(op)).toBe(403);
    }
  }
  expect(await since()).toEqual([]);
});

test("a user gets 403 on every route of another user's account, and Stalwart is not asked", async () => {
  const scoped = operations.filter(isAccountScoped);
  expect(scoped.length).toBeGreaterThanOrEqual(25);
  for (const [who, acting, other] of [
    [people.a, A, B],
    [people.b, B, A],
  ] as const) {
    const { foreignCalls } = await markStalwartLog();
    for (const op of scoped) {
      const answer = await who.call(
        op.method,
        concrete(op.path, { accountId: other }),
      );
      expect(answer.status, `${key(op)} on ${other}`).toBe(403);
    }
    expect(await foreignCalls(acting)).toEqual([]);
  }
});

test("the same routes on a user's own account are let through by the guard", async () => {
  // Reads only: they have no side effect. Not a 401 or 403 (the answer itself,
  // 200 or a validation error, is the module's business).
  const reads = operations.filter(
    (o) =>
      isAccountScoped(o) &&
      o.method === "GET" &&
      !o.path.includes("{", o.path.indexOf("}") + 1),
  );
  expect(reads.length).toBeGreaterThanOrEqual(8);
  for (const op of reads) {
    const answer = await people.a.call(
      op.method,
      concrete(op.path, { accountId: A }),
    );
    expect([401, 403], key(op)).not.toContain(answer.status);
  }
});

test("a Sluice token is refused on every session-only route", async () => {
  const created = await people.root.post("/auth/tokens", {
    name: "matrix token",
    scope: "write",
  });
  const { token, id } = created.json<{ token: string; id: number }>();
  try {
    const only = operations.filter(sessionOnly);
    expect(only.length).toBeGreaterThanOrEqual(5);
    for (const op of only) {
      const answer = await anonymous.call(op.method, concrete(op.path), {
        headers: { authorization: `Bearer ${token}` },
      });
      expect(answer.status, key(op)).toBe(401);
    }
    // It does open the routes meant for tokens.
    const entity = await anonymous.get("/api/companies", {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(entity.status).toBe(200);
  } finally {
    await people.root.delete(`/auth/tokens/${id}`);
  }
});
