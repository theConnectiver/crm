import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import { deviceLabel } from "../src/settings/sessions.ts";
import type { Db } from "../src/db/open.ts";
import { makeBareApp } from "./helpers.ts";
import {
  defaultMailAccounts,
  startFakeMailServer,
  type FakeMailServer,
} from "./fixtures/jmap-mail-server.ts";

let current:
  { app: FastifyInstance; db: Db; server: FakeMailServer } | undefined;
afterEach(async () => {
  await current?.app.close();
  current?.db.close();
  await current?.server.close();
  current = undefined;
});

async function setup() {
  const accounts = defaultMailAccounts();
  accounts["acc-a"]!.mailboxes.push({
    id: "a-drafts",
    name: "Drafts",
    parentId: null,
    role: "drafts",
    sortOrder: 6,
    isSubscribed: true,
  });
  const server = await startFakeMailServer({ accounts });
  const { app, db } = await makeBareApp(
    { STALWART_INTERNAL_URL: server.origin, STALWART_ADMIN_KEY: server.key },
    { requestsPerMinute: 10_000, authFailuresPerMinute: 10_000 },
  );
  current = { app, db, server };
  const sameSite = { "sec-fetch-site": "same-origin" };
  const addUser = (n: string, role: "user" | "super-admin") => {
    const email = `${n}@example.test`;
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, ?, 0)",
    ).run(`acc-${n}`, email, role);
    return { subject: `acc-${n}`, email };
  };
  const login = (who: { subject: string; email: string }) => {
    const token = app.sessions.create(who);
    return {
      token,
      headers: { cookie: `${SESSION_COOKIE}=${token}`, ...sameSite },
    };
  };
  const a = login(addUser("a", "user"));
  const b = login(addUser("b", "user"));
  const root = login(addUser("root", "super-admin"));
  await app.ready();
  const send = (
    who: { headers: Record<string, string> } | null,
    method: "GET" | "PUT" | "POST" | "PATCH" | "DELETE",
    url: string,
    payload?: unknown,
  ) =>
    app.inject({
      method,
      url,
      headers: who?.headers ?? {},
      payload: payload as object | undefined,
    });
  const s = (account: string) => `/api/settings/accounts/${account}`;
  return { app, db, server, a, b, root, send, s, login, addUser };
}

const AUDITS =
  "select actor, action, entity, before_json from audit_log order by id";

describe("signature", () => {
  it("returns the saved signature and uses it on a new draft", async () => {
    const { a, send, s, server } = await setup();
    const put = await send(
      a,
      "PUT",
      `${s("acc-a")}/identities/a-id1/signature`,
      {
        html: "<p>Best,<br><b>Ann</b></p><script>x()</script>",
      },
    );
    expect(put.statusCode).toBe(200);
    expect(put.json().signatureHtml).not.toContain("script");

    const got = await send(
      a,
      "GET",
      `${s("acc-a")}/identities/a-id1/signature`,
    );
    expect(got.json()).toEqual({
      identityId: "a-id1",
      email: "a@example.test",
      signatureHtml: put.json().signatureHtml,
    });
    expect(got.json().signatureHtml).toContain("Ann");
    // The text alternative was written too.
    expect(
      (server.account("acc-a").identities![0] as { textSignature: string })
        .textSignature,
    ).toContain("Ann");

    const draft = await send(a, "POST", "/api/mail/accounts/acc-a/drafts", {
      identityId: "a-id1",
      to: [{ email: "b@example.test" }],
      subject: "New",
      html: "<p>Hi</p>",
    });
    expect(draft.statusCode).toBe(200);
    const reopened = await send(
      a,
      "GET",
      `/api/mail/accounts/acc-a/drafts/${draft.json().id}`,
    );
    expect(reopened.json().html).toContain("Ann");
    expect(reopened.json().html.match(/crm-signature/g)).toHaveLength(1);
  });

  it("clears a signature with an empty string and refuses unknown fields, big bodies and foreign identities", async () => {
    const { a, send, s } = await setup();
    const url = `${s("acc-a")}/identities/a-id2/signature`;
    expect((await send(a, "GET", url)).json().signatureHtml).toContain(
      "sales team",
    );
    expect((await send(a, "PUT", url, { html: "" })).json().signatureHtml).toBe(
      "",
    );
    expect((await send(a, "GET", url)).json().signatureHtml).toBe("");
    expect(
      (await send(a, "PUT", url, { html: "x", extra: 1 })).statusCode,
    ).toBe(400);
    expect(
      (await send(a, "PUT", url, { html: "x".repeat(20_001) })).statusCode,
    ).toBe(400);
    // An identity of another account is not found under this account.
    expect(
      (await send(a, "GET", `${s("acc-a")}/identities/b-id1/signature`))
        .statusCode,
    ).toBe(404);
  });

  it("answers 403 to A on B's identities and 200 to the super-admin", async () => {
    const { a, root, send, s } = await setup();
    const url = `${s("acc-b")}/identities/b-id1/signature`;
    expect((await send(a, "GET", url)).statusCode).toBe(403);
    expect((await send(a, "PUT", url, { html: "<p>x</p>" })).statusCode).toBe(
      403,
    );
    expect((await send(root, "GET", url)).statusCode).toBe(200);
  });
});

describe("auto-reply", () => {
  const url = (account: string) =>
    `/api/settings/accounts/${account}/auto-reply`;

  it("turns on and off and reads back what was written", async () => {
    const { a, send } = await setup();
    expect((await send(a, "GET", url("acc-a"))).json()).toEqual({
      isEnabled: false,
      fromDate: null,
      toDate: null,
      subject: null,
      textBody: null,
    });
    const on = {
      isEnabled: true,
      fromDate: "2026-12-01T00:00:00Z",
      toDate: "2026-12-15T00:00:00Z",
      subject: "Away",
      textBody: "Back on the 15th.",
    };
    expect((await send(a, "PUT", url("acc-a"), on)).json()).toEqual(on);
    expect((await send(a, "GET", url("acc-a"))).json()).toEqual(on);
    const off = { ...on, isEnabled: false };
    expect((await send(a, "PUT", url("acc-a"), off)).json().isEnabled).toBe(
      false,
    );
    expect((await send(a, "GET", url("acc-a"))).json().isEnabled).toBe(false);
  });

  it("refuses an enabled reply with no message, a reversed period and unknown fields", async () => {
    const { a, send } = await setup();
    expect(
      (await send(a, "PUT", url("acc-a"), { isEnabled: true })).statusCode,
    ).toBe(400);
    expect(
      (
        await send(a, "PUT", url("acc-a"), {
          isEnabled: true,
          textBody: "x",
          fromDate: "2026-12-15T00:00:00Z",
          toDate: "2026-12-01T00:00:00Z",
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await send(a, "PUT", url("acc-a"), {
          isEnabled: false,
          accountId: "acc-b",
        })
      ).statusCode,
    ).toBe(400);
  });

  it("keeps A out of B's auto-reply (403) and writes the account of the URL only", async () => {
    const { a, b, send, server } = await setup();
    expect((await send(a, "GET", url("acc-b"))).statusCode).toBe(403);
    expect(
      (await send(a, "PUT", url("acc-b"), { isEnabled: true, textBody: "x" }))
        .statusCode,
    ).toBe(403);
    expect(server.account("acc-b").vacation).toBeUndefined();
    await send(b, "PUT", url("acc-b"), {
      isEnabled: true,
      textBody: "B is away",
    });
    expect((await send(a, "GET", url("acc-a"))).json().isEnabled).toBe(false);
  });
});

describe("filters (Sieve)", () => {
  const script =
    'require ["fileinto"];\nif header :contains "subject" "invoice" { fileinto "Invoices"; }\n';

  it("creates, lists, reads, edits, disables, enables and deletes a script", async () => {
    const { a, send, s, db } = await setup();
    const base = `${s("acc-a")}/filters`;
    const created = await send(a, "POST", base, {
      name: "Invoices",
      content: script,
      isActive: true,
    });
    expect(created.statusCode).toBe(201);
    const id = created.json().id as string;
    expect(created.json()).toEqual({ id, name: "Invoices", isActive: true });

    expect((await send(a, "GET", base)).json().filters).toEqual([
      { id, name: "Invoices", isActive: true },
    ]);
    expect((await send(a, "GET", `${base}/${id}`)).json().content).toBe(script);

    const edited = await send(a, "PUT", `${base}/${id}`, {
      name: "Bills",
      content: `${script}stop;\n`,
    });
    expect(edited.json()).toEqual({ id, name: "Bills", isActive: true });
    expect((await send(a, "GET", `${base}/${id}`)).json().content).toContain(
      "stop;",
    );

    const off = await send(a, "PATCH", `${base}/${id}`, { isActive: false });
    expect(off.json().isActive).toBe(false);
    expect((await send(a, "GET", base)).json().filters[0].isActive).toBe(false);
    const on = await send(a, "PATCH", `${base}/${id}`, { isActive: true });
    expect(on.json().isActive).toBe(true);

    expect((await send(a, "DELETE", `${base}/${id}`)).statusCode).toBe(204);
    expect((await send(a, "GET", base)).json().filters).toEqual([]);
    expect((await send(a, "GET", `${base}/${id}`)).statusCode).toBe(404);

    const audits = (
      db.prepare(AUDITS).all() as { action: string; entity: string }[]
    ).filter((x) => x.entity === "sieve_script");
    expect(audits.map((x) => x.action)).toEqual([
      "create",
      "update",
      "update",
      "update",
      "delete",
    ]);
  });

  it("enabling a script disables the active one (one active script)", async () => {
    const { a, send, s } = await setup();
    const base = `${s("acc-a")}/filters`;
    const one = (
      await send(a, "POST", base, {
        name: "One",
        content: script,
        isActive: true,
      })
    ).json();
    const two = (
      await send(a, "POST", base, { name: "Two", content: script })
    ).json();
    await send(a, "PATCH", `${base}/${two.id}`, { isActive: true });
    const list = (await send(a, "GET", base)).json().filters as {
      id: string;
      isActive: boolean;
    }[];
    expect(list.find((f) => f.id === one.id)!.isActive).toBe(false);
    expect(list.find((f) => f.id === two.id)!.isActive).toBe(true);
  });

  it("answers 400 to a script Stalwart refuses and stores nothing", async () => {
    const { a, send, s, server } = await setup();
    const res = await send(a, "POST", `${s("acc-a")}/filters`, {
      name: "Broken",
      content: "SYNTAX-ERROR",
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toContain("not valid");
    expect(server.account("acc-a").sieve ?? []).toEqual([]);
  });

  it("refuses unknown fields, empty or oversized scripts, bad names and bad ids", async () => {
    const { a, send, s } = await setup();
    const base = `${s("acc-a")}/filters`;
    const bad = [
      { name: "x", content: script, extra: true },
      { name: "x", content: "" },
      { name: "x", content: "a".repeat(64 * 1024 + 1) },
      { name: "", content: script },
      { name: "line\nbreak", content: script },
      { name: "x", content: "nul\u0000" },
    ];
    for (const body of bad) {
      expect(
        (await send(a, "POST", base, body)).statusCode,
        JSON.stringify(body).slice(0, 40),
      ).toBe(400);
    }
    expect((await send(a, "GET", `${base}/..%2Fx`)).statusCode).toBe(400);
    expect(
      (await send(a, "PATCH", `${base}/s1`, { isActive: "yes" })).statusCode,
    ).toBe(400);
  });

  it("answers 403 to A on B's filters and never shows them", async () => {
    const { a, b, root, send, s } = await setup();
    const own = (
      await send(b, "POST", `${s("acc-b")}/filters`, {
        name: "B only",
        content: script,
      })
    ).json();
    const base = `${s("acc-b")}/filters`;
    expect((await send(a, "GET", base)).statusCode).toBe(403);
    expect((await send(a, "GET", `${base}/${own.id}`)).statusCode).toBe(403);
    expect(
      (await send(a, "POST", base, { name: "x", content: script })).statusCode,
    ).toBe(403);
    expect(
      (
        await send(a, "PUT", `${base}/${own.id}`, {
          name: "x",
          content: script,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (await send(a, "PATCH", `${base}/${own.id}`, { isActive: true }))
        .statusCode,
    ).toBe(403);
    expect((await send(a, "DELETE", `${base}/${own.id}`)).statusCode).toBe(403);
    // B's script id under A's own account is simply not found.
    expect(
      (await send(a, "GET", `${s("acc-a")}/filters/${own.id}`)).statusCode,
    ).toBe(404);
    expect(
      (await send(a, "DELETE", `${s("acc-a")}/filters/${own.id}`)).statusCode,
    ).toBe(404);
    expect((await send(root, "GET", base)).json().filters).toHaveLength(1);
  });

  it("writes the audit entry before the destroy call, and makes no call when the audit cannot be written", async () => {
    const { a, send, s, db, server } = await setup();
    const base = `${s("acc-a")}/filters`;
    const made = (
      await send(a, "POST", base, { name: "Keep", content: script })
    ).json();
    db.exec("drop table audit_log");
    const before = server.requests.length;
    const res = await send(a, "DELETE", `${base}/${made.id}`);
    expect(res.statusCode).toBe(500);
    // Only the read that found the script went out: no SieveScript/set.
    const methods = server.requests
      .slice(before)
      .flatMap(
        (r) =>
          (r.body as { methodCalls?: [string][] } | null)?.methodCalls ?? [],
      )
      .map(([m]) => m);
    expect(methods).not.toContain("SieveScript/set");
    expect(server.account("acc-a").sieve).toHaveLength(1);
  });
});

describe("sessions", () => {
  it("lists the user's sessions, marks the current one, and shows nothing of other users", async () => {
    const { a, b, send, login, addUser } = await setup();
    const a2 = login({ subject: "acc-a", email: "a@example.test" });
    void addUser;
    const list = (await send(a, "GET", "/api/settings/sessions")).json()
      .sessions as {
      id: string;
      current: boolean;
    }[];
    expect(list).toHaveLength(2);
    expect(list.filter((x) => x.current)).toHaveLength(1);
    const asB = (await send(b, "GET", "/api/settings/sessions")).json()
      .sessions;
    expect(asB).toHaveLength(1);
    expect(asB[0].id).not.toBe(list[0]!.id);
    // The cookie value is never in an answer.
    const body = (await send(a, "GET", "/api/settings/sessions")).body;
    expect(body).not.toContain(a.token);
    expect(body).not.toContain(a2.token);
  });

  it("revokes another session: it ends, the caller's stays", async () => {
    const { a, send, login, db } = await setup();
    const other = login({ subject: "acc-a", email: "a@example.test" });
    const list = (await send(a, "GET", "/api/settings/sessions")).json()
      .sessions as {
      id: string;
      current: boolean;
    }[];
    const target = list.find((x) => !x.current)!;
    expect((await send(other, "GET", "/auth/session")).statusCode).toBe(200);
    expect(
      (await send(a, "DELETE", `/api/settings/sessions/${target.id}`))
        .statusCode,
    ).toBe(204);
    expect((await send(other, "GET", "/auth/session")).statusCode).toBe(401);
    expect((await send(a, "GET", "/auth/session")).statusCode).toBe(200);
    expect(
      (await send(a, "GET", "/api/settings/sessions")).json().sessions,
    ).toHaveLength(1);
    const audit = (
      db.prepare(AUDITS).all() as { entity: string; before_json: string }[]
    ).filter((x) => x.entity === "crm_session");
    expect(audit).toHaveLength(1);
    expect(audit[0]!.before_json).toContain(target.id);
  });

  it("cannot revoke another user's session (404) and refuses bad ids (400)", async () => {
    const { a, b, send } = await setup();
    const bId = (await send(b, "GET", "/api/settings/sessions")).json()
      .sessions[0].id;
    expect(
      (await send(a, "DELETE", `/api/settings/sessions/${bId}`)).statusCode,
    ).toBe(404);
    expect((await send(b, "GET", "/auth/session")).statusCode).toBe(200);
    expect(
      (await send(a, "DELETE", "/api/settings/sessions/nope")).statusCode,
    ).toBe(400);
  });

  it("lists the device and browser read from each session's user agent, and never the raw header", async () => {
    const { app, a, send } = await setup();
    app.sessions.create(
      { subject: "acc-a", email: "a@example.test" },
      { userAgent: CHROME_ON_WINDOWS },
    );
    const answer = await send(a, "GET", "/api/settings/sessions");
    const list = answer.json().sessions as {
      current: boolean;
      device: string | null;
      browser: string | null;
    }[];
    expect(list.find((x) => !x.current)).toMatchObject({
      device: "Windows",
      browser: "Chrome",
    });
    // The caller's own session was created without a user agent.
    expect(list.find((x) => x.current)).toMatchObject({
      device: null,
      browser: null,
    });
    expect(answer.body).not.toContain("Mozilla");
  });

  it("keeps at most 300 characters of a user agent", async () => {
    const { app, db } = await setup();
    app.sessions.create(
      { subject: "acc-a", email: "a@example.test" },
      { userAgent: "x".repeat(1000) },
    );
    const row = db
      .prepare(
        "select length(user_agent) as n from sessions where user_agent like 'x%'",
      )
      .get() as { n: number };
    expect(row.n).toBe(300);
  });
});

const CHROME_ON_WINDOWS =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

describe("deviceLabel", () => {
  it.each([
    [CHROME_ON_WINDOWS, "Windows", "Chrome"],
    [
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
      "iPhone",
      "Safari",
    ],
    [
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.6478.153 Mobile/15E148 Safari/604.1",
      "iPhone",
      "Chrome",
    ],
    [
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
      "Android",
      "Chrome",
    ],
    [
      "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36",
      "Android",
      "Samsung Internet",
    ],
    [
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
      "Mac",
      "Safari",
    ],
    [
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:127.0) Gecko/20100101 Firefox/127.0",
      "Mac",
      "Firefox",
    ],
    [
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0",
      "Linux",
      "Edge",
    ],
    [
      "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
      "ChromeOS",
      "Chrome",
    ],
  ])(
    "reads user agent #%# as the right device and browser",
    (ua, device, browser) => {
      expect(deviceLabel(ua)).toEqual({ device, browser });
    },
  );

  it("answers null for both parts when the user agent is missing or unknown", () => {
    for (const ua of [undefined, null, "", "curl/8.4.0"]) {
      expect(deviceLabel(ua)).toEqual({ device: null, browser: null });
    }
  });
});

describe("authorization of the settings routes", () => {
  it("answers 401 without credentials and refuses a token (session only) on every route", async () => {
    const { app, send, s } = await setup();
    const routes = app.routeTable.filter(({ url }) =>
      url.startsWith("/api/settings/"),
    );
    expect(routes.length).toBeGreaterThanOrEqual(14);
    const { token } = app.tokens.create("t", "write");
    for (const { method, url, config } of routes) {
      if (method === "HEAD" || method === "OPTIONS") continue;
      expect(["own-account", "session"]).toContain(config?.policy);
      const path = url
        .replace(":accountId", "acc-a")
        .replace(":identityId", "a-id1")
        .replace(":filterId", "s1")
        .replace(":id", "0".repeat(24));
      const none = await send(
        null,
        method as "GET",
        path,
        method === "GET" ? undefined : {},
      );
      expect(none.statusCode, `${method} ${url}`).toBe(401);
      const withToken = await app.inject({
        method: method as "GET",
        url: path,
        headers: { authorization: `Bearer ${token}` },
        payload: method === "GET" ? undefined : {},
      });
      expect(withToken.statusCode, `token ${method} ${url}`).toBe(401);
    }
    void s;
  });

  it("answers 401 to a disabled user", async () => {
    const { a, db, send, s } = await setup();
    db.prepare("update users set disabled_at = 1 where email = ?").run(
      "a@example.test",
    );
    expect((await send(a, "GET", `${s("acc-a")}/filters`)).statusCode).toBe(
      401,
    );
    expect((await send(a, "GET", "/api/settings/sessions")).statusCode).toBe(
      401,
    );
  });

  it("refuses a cross-site write", async () => {
    const { a, send, s } = await setup();
    const cross = { headers: { ...a.headers, "sec-fetch-site": "cross-site" } };
    expect(
      (
        await send(cross, "PUT", `${s("acc-a")}/auto-reply`, {
          isEnabled: false,
        })
      ).statusCode,
    ).toBe(403);
  });
});
