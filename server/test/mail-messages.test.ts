import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import type { Db } from "../src/db/open.ts";
import {
  ALLOWED_KEYWORDS,
  assertClosedPatch,
} from "../src/mail/jmap/messageActions.ts";
import {
  attachmentDisposition,
  safeFileName,
} from "../src/mail/routes/messages.ts";
import { makeBareApp } from "./helpers.ts";
import {
  defaultMailAccounts,
  startFakeMailServer,
  type FakeMailServer,
  type MailAccountSeed,
} from "./fixtures/jmap-mail-server.ts";

let current:
  { app: FastifyInstance; db: Db; server: FakeMailServer } | undefined;
afterEach(async () => {
  await current?.app.close();
  current?.db.close();
  await current?.server.close();
  current = undefined;
});

/** Account A with the usual folders plus Archive, Trash and a custom folder, and N messages. */
function accounts(extraMessages = 0): Record<string, MailAccountSeed> {
  const base = defaultMailAccounts();
  const a = base["acc-a"]!;
  a.mailboxes.push(
    {
      id: "a-archive",
      name: "Archive",
      parentId: null,
      role: "archive",
      sortOrder: 3,
      isSubscribed: true,
    },
    {
      id: "a-trash",
      name: "Trash",
      parentId: null,
      role: "trash",
      sortOrder: 4,
      isSubscribed: true,
    },
    {
      id: "a-clients",
      name: "Clients",
      parentId: null,
      role: null,
      sortOrder: 5,
      isSubscribed: true,
    },
  );
  a.emails[0]!.from = [{ name: "Zoe", email: "zoe@example.test" }];
  a.emails[1]!.from = [{ name: "Adam", email: "adam@example.test" }];
  for (let i = 0; i < extraMessages; i++) {
    a.emails.push({
      id: `a-bulk-${i}`,
      mailboxIds: { "a-clients": true },
      keywords: {},
      subject: `Bulk ${i}`,
      receivedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(),
      preview: `preview ${i}`,
      blobId: "a-blob1",
    });
  }
  return base;
}

async function setup(
  extraMessages = 0,
  tweak?: (seed: Record<string, MailAccountSeed>) => void,
) {
  const seed = accounts(extraMessages);
  tweak?.(seed);
  const server = await startFakeMailServer({ accounts: seed });
  const { app, db } = await makeBareApp(
    { STALWART_INTERNAL_URL: server.origin, STALWART_ADMIN_KEY: server.key },
    { requestsPerMinute: 10_000, authFailuresPerMinute: 10_000 },
  );
  current = { app, db, server };
  const addUser = (n: string, role: "user" | "super-admin") => {
    const email = `${n}@example.test`;
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, ?, 0)",
    ).run(`acc-${n}`, email, role);
    return {
      headers: {
        cookie: `${SESSION_COOKIE}=${app.sessions.create({ subject: `acc-${n}`, email })}`,
        "sec-fetch-site": "same-origin",
      },
    };
  };
  const a = addUser("a", "user");
  const b = addUser("b", "user");
  const root = addUser("root", "super-admin");
  await app.ready();
  const act = (headers: { cookie: string }, account: string, body: unknown) =>
    app.inject({
      method: "POST",
      url: `/api/mail/accounts/${account}/messages/actions`,
      headers,
      payload: body as object,
    });
  const list = (headers: { cookie: string }, account: string, query = "") =>
    app.inject({
      url: `/api/mail/accounts/${account}/messages${query}`,
      headers,
    });
  return { app, server, a, b, root, act, list };
}

describe("message list", () => {
  it("shows sender, subject, text preview and date of a folder, newest first", async () => {
    const { a, list } = await setup();
    const res = await list(a.headers, "acc-a", "?mailboxId=a-inbox");
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.total).toBe(2);
    expect(body.items.map((m: { id: string }) => m.id)).toEqual([
      "a-m2",
      "a-m1",
    ]);
    expect(body.items[1]).toMatchObject({
      subject: "Quote for A",
      preview: "Hello from A",
      receivedAt: "2026-11-20T10:00:00Z",
      from: [{ name: "Zoe", email: "zoe@example.test" }],
    });
    expect(Object.keys(body.items[1]).sort()).toEqual([
      "from",
      "hasAttachment",
      "id",
      "keywords",
      "mailboxIds",
      "preview",
      "receivedAt",
      "size",
      "subject",
      "threadId",
    ]);
  });

  it("pages 200 messages without error and without overlap", async () => {
    const { a, list } = await setup(200);
    const seen = new Set<string>();
    let position = 0;
    let total = 0;
    for (;;) {
      const res = await list(
        a.headers,
        "acc-a",
        `?mailboxId=a-clients&limit=50&position=${position}`,
      );
      expect(res.statusCode).toBe(200);
      const page = res.json();
      total = page.total;
      for (const m of page.items) seen.add(m.id);
      if (page.items.length < 50) break;
      position += 50;
    }
    expect(total).toBe(200);
    expect(seen.size).toBe(200);
  });

  it("sorts by sender, ascending", async () => {
    const { a, list } = await setup();
    const res = await list(
      a.headers,
      "acc-a",
      "?mailboxId=a-inbox&sort=from&order=asc",
    );
    expect(res.json().items.map((m: { id: string }) => m.id)).toEqual([
      "a-m2",
      "a-m1",
    ]);
  });

  it("returns only the matches of a search", async () => {
    const { a, list } = await setup();
    const res = await list(a.headers, "acc-a", "?q=invoice");
    expect(res.json().items.map((m: { id: string }) => m.id)).toEqual(["a-m2"]);
  });

  describe("advanced filters run on the server", () => {
    const BULK = 120;
    // 120 messages, newest first by index; 3 attachments far beyond the first page.
    const withExtras = (seed: Record<string, MailAccountSeed>) => {
      const bulk = seed["acc-a"]!.emails.filter((e) =>
        e.id.startsWith("a-bulk-"),
      );
      for (const i of [5, 60, 110]) bulk[i]!.hasAttachment = true;
      for (const i of [7, 61]) bulk[i]!.keywords = { $seen: true };
      for (const i of [9, 62]) bulk[i]!.keywords = { $flagged: true };
      seed["acc-b"]!.emails.push({
        id: "b-att",
        mailboxIds: { "b-inbox": true },
        keywords: {},
        subject: "Secret of B",
        receivedAt: "2026-01-01T00:00:00Z",
        hasAttachment: true,
      });
    };
    const ids = (res: { json: () => { items: { id: string }[] } }) =>
      res.json().items.map((m) => m.id);

    it("returns all 3 attachments although they lie beyond the first page", async () => {
      const { a, list } = await setup(BULK, withExtras);
      const res = await list(
        a.headers,
        "acc-a",
        "?mailboxId=a-clients&hasAttachment=true&limit=50",
      );
      expect(res.statusCode).toBe(200);
      expect(res.json().total).toBe(3);
      expect(ids(res).sort()).toEqual(
        ["a-bulk-5", "a-bulk-60", "a-bulk-110"].sort(),
      );
    });

    it("keeps only unread messages", async () => {
      const { a, list } = await setup(BULK, withExtras);
      const res = await list(
        a.headers,
        "acc-a",
        "?mailboxId=a-clients&unread=true&limit=200",
      );
      expect(res.json().total).toBe(BULK - 2);
      expect(ids(res)).not.toContain("a-bulk-7");
    });

    it("keeps only starred messages", async () => {
      const { a, list } = await setup(BULK, withExtras);
      const res = await list(
        a.headers,
        "acc-a",
        "?mailboxId=a-clients&starred=true",
      );
      expect(ids(res).sort()).toEqual(["a-bulk-62", "a-bulk-9"]);
    });

    it("keeps only the messages of a date range", async () => {
      const { a, list } = await setup(BULK, withExtras);
      const after = "2026-01-01T00:00:10Z";
      const before = "2026-01-01T00:00:13Z";
      const res = await list(
        a.headers,
        "acc-a",
        `?mailboxId=a-clients&after=${after}&before=${before}&order=asc`,
      );
      expect(ids(res)).toEqual(["a-bulk-10", "a-bulk-11", "a-bulk-12"]);
    });

    it("combines the filters", async () => {
      const { a, list } = await setup(BULK, withExtras);
      const res = await list(
        a.headers,
        "acc-a",
        "?mailboxId=a-clients&hasAttachment=true&before=2026-01-01T00:01:00Z",
      );
      expect(ids(res).sort()).toEqual(["a-bulk-5"]);
    });

    it("filters by sender name or address, case-insensitively and trimmed", async () => {
      const { a, list } = await setup();
      const by = async (v: string) =>
        ids(
          await list(
            a.headers,
            "acc-a",
            `?mailboxId=a-inbox&from=${encodeURIComponent(v)}`,
          ),
        );
      expect(await by("ZOE")).toEqual(["a-m1"]);
      expect(await by("  adam@EXAMPLE  ")).toEqual(["a-m2"]);
      expect(await by("nobody")).toEqual([]);
    });

    it("filters by subject, case-insensitively and trimmed", async () => {
      const { a, list } = await setup();
      const by = async (v: string) =>
        ids(
          await list(
            a.headers,
            "acc-a",
            `?mailboxId=a-inbox&subject=${encodeURIComponent(v)}`,
          ),
        );
      expect(await by(" INVOICE ")).toEqual(["a-m2"]);
      expect(await by("quote")).toEqual(["a-m1"]);
    });

    it("refuses an empty or control-character from or subject", async () => {
      const { a, list } = await setup();
      for (const q of [
        "from=",
        "from=%20%20",
        "subject=",
        "subject=%20",
        "from=a%00b",
        "subject=a%0Db",
        "subject=a%7Fb",
      ]) {
        expect((await list(a.headers, "acc-a", `?${q}`)).statusCode).toBe(400);
      }
    });

    it("refuses malformed filter values", async () => {
      const { a, list } = await setup(BULK, withExtras);
      for (const q of [
        "hasAttachment=yes",
        "unread=1",
        "after=yesterday",
        "before=2026-13-45T00:00:00Z",
        "after=2026-01-01",
      ]) {
        expect((await list(a.headers, "acc-a", `?${q}`)).statusCode).toBe(400);
      }
    });

    it("never shows the mail of user A to user B", async () => {
      const { b, list } = await setup(BULK, withExtras);
      const own = await list(b.headers, "acc-b", "?hasAttachment=true");
      expect(ids(own)).toEqual(["b-att"]);
      const other = await list(b.headers, "acc-a", "?hasAttachment=true");
      expect(other.statusCode).toBeGreaterThanOrEqual(403);
      expect(other.statusCode).toBeLessThanOrEqual(404);
    });
  });

  it("refuses a limit above the maximum", async () => {
    const { a, list } = await setup();
    expect((await list(a.headers, "acc-a", "?limit=5000")).statusCode).toBe(
      400,
    );
  });
});

describe("message actions", () => {
  const flags = async (
    list: Awaited<ReturnType<typeof setup>>["list"],
    h: { cookie: string },
  ) =>
    Object.fromEntries(
      (await list(h, "acc-a"))
        .json()
        .items.map((m: { id: string; keywords: object }) => [m.id, m.keywords]),
    );

  it("marks read and unread, and the state persists on the next read", async () => {
    const { a, act, list } = await setup();
    expect(
      (
        await act(a.headers, "acc-a", { ids: ["a-m1"], action: "markRead" })
      ).json(),
    ).toEqual({ updated: ["a-m1"], failed: [] });
    expect((await flags(list, a.headers))["a-m1"]).toEqual({ $seen: true });
    await act(a.headers, "acc-a", {
      ids: ["a-m1", "a-m2"],
      action: "markUnread",
    });
    const after = await flags(list, a.headers);
    expect(after["a-m1"]).toEqual({});
    expect(after["a-m2"]).toEqual({});
  });

  it("reports a repeated id once", async () => {
    const { a, act } = await setup();
    const res = await act(a.headers, "acc-a", {
      ids: ["a-m1", "a-m1"],
      action: "markRead",
    });
    expect(res.json()).toEqual({ updated: ["a-m1"], failed: [] });
  });

  it("flags and unflags several messages at once", async () => {
    const { a, act, list } = await setup();
    await act(a.headers, "acc-a", { ids: ["a-m1", "a-m2"], action: "flag" });
    expect(await flags(list, a.headers)).toMatchObject({
      "a-m1": { $flagged: true },
      "a-m2": { $seen: true, $flagged: true },
    });
    await act(a.headers, "acc-a", { ids: ["a-m1"], action: "unflag" });
    expect((await flags(list, a.headers))["a-m1"]).toEqual({});
  });

  it("moves, archives and trashes; the folder counters follow", async () => {
    const { app, a, act } = await setup();
    await act(a.headers, "acc-a", {
      ids: ["a-m1"],
      action: "move",
      mailboxId: "a-clients",
    });
    await act(a.headers, "acc-a", { ids: ["a-m2"], action: "archive" });
    const counters = async () =>
      Object.fromEntries(
        (
          await app.inject({
            url: "/api/mail/accounts/acc-a/mailboxes",
            headers: a.headers,
          })
        )
          .json()
          .map((m: { id: string; totalEmails: number }) => [
            m.id,
            m.totalEmails,
          ]),
      );
    expect(await counters()).toMatchObject({
      "a-inbox": 0,
      "a-clients": 1,
      "a-archive": 1,
    });
    await act(a.headers, "acc-a", { ids: ["a-m1"], action: "trash" });
    expect(await counters()).toMatchObject({ "a-clients": 0, "a-trash": 1 });
  });

  it("deletes for good", async () => {
    const { a, act, list } = await setup();
    const res = await act(a.headers, "acc-a", {
      ids: ["a-m1"],
      action: "destroy",
    });
    expect(res.json()).toEqual({ updated: ["a-m1"], failed: [] });
    expect((await list(a.headers, "acc-a")).json().total).toBe(1);
  });

  it("reports a message that does not exist instead of failing the whole action", async () => {
    const { a, act } = await setup();
    const res = await act(a.headers, "acc-a", {
      ids: ["a-m1", "a-nope"],
      action: "archive",
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().updated).toEqual(["a-m1"]);
    expect(res.json().failed).toEqual([
      expect.objectContaining({ id: "a-nope", type: "notFound" }),
    ]);
  });

  it("refuses a move to a folder of another account before any Email/set is sent", async () => {
    const { a, act, server } = await setup();
    const res = await act(a.headers, "acc-a", {
      ids: ["a-m1"],
      action: "move",
      mailboxId: "b-inbox",
    });
    expect(res.statusCode).toBe(400);
    const sent = server.requests.flatMap((r) =>
      ((r.body as { methodCalls?: [string][] } | null)?.methodCalls ?? []).map(
        (c) => c[0],
      ),
    );
    expect(sent).not.toContain("Email/set");
  });

  it("refuses a move without a folder, and a folder given to another action", async () => {
    const { a, act } = await setup();
    expect(
      (await act(a.headers, "acc-a", { ids: ["a-m1"], action: "move" }))
        .statusCode,
    ).toBe(400);
    expect(
      (
        await act(a.headers, "acc-a", {
          ids: ["a-m1"],
          action: "flag",
          mailboxId: "a-clients",
        })
      ).statusCode,
    ).toBe(400);
  });

  it("refuses any action outside the closed list", async () => {
    const { a, act, server } = await setup();
    const before = server.requests.length;
    for (const body of [
      { ids: ["a-m1"], action: "setKeywords" },
      { ids: [], action: "markRead" },
      { ids: ["../x"], action: "markRead" },
    ]) {
      const res = await act(a.headers, "acc-a", body);
      expect(res.statusCode, JSON.stringify(body)).toBe(400);
    }
    expect(server.requests.length).toBe(before);
  });

  it("ignores extra fields: only the patch built from the action is sent", async () => {
    const { a, act, server } = await setup();
    await act(a.headers, "acc-a", {
      ids: ["a-m1"],
      action: "markRead",
      patch: { "keywords/$draft": true, subject: "x" },
    });
    const sets = server.requests.flatMap((r) =>
      (
        (r.body as { methodCalls?: [string, Record<string, unknown>][] } | null)
          ?.methodCalls ?? []
      ).filter(([m]) => m === "Email/set"),
    );
    expect(sets.map(([, args]) => args.update)).toEqual([
      { "a-m1": { "keywords/$seen": true } },
    ]);
  });

  it("creates the Archive folder on the first archive of a mailbox that has none", async () => {
    const { b, act } = await setup();
    const res = await act(b.headers, "acc-b", {
      ids: ["b-m1"],
      action: "archive",
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().updated).toEqual(["b-m1"]);
  });
});

describe("unified inbox", () => {
  it("merges the inboxes of every account the super-admin may open, newest first, each row tagged", async () => {
    const { root, app } = await setup();
    const res = await app.inject({
      url: "/api/mail/inboxes/messages",
      headers: root.headers,
    });
    expect(res.statusCode).toBe(200);
    const { items } = res.json() as {
      items: { accountId: string; receivedAt: string | null }[];
    };
    expect(new Set(items.map((m) => m.accountId)).size).toBeGreaterThan(1);
    const dates = items.map((m) => m.receivedAt ?? "");
    expect(dates).toEqual([...dates].sort().reverse());
  });

  it("only covers the caller's own account for a plain user", async () => {
    const { a, app } = await setup();
    const res = await app.inject({
      url: "/api/mail/inboxes/messages",
      headers: a.headers,
    });
    expect(res.statusCode).toBe(200);
    const accounts = new Set(
      (res.json() as { items: { accountId: string }[] }).items.map(
        (m) => m.accountId,
      ),
    );
    expect([...accounts]).toEqual(["acc-a"]);
  });

  it("pages beyond 200 messages of one account", async () => {
    const { a, app } = await setup(0, (seed) => {
      for (let i = 0; i < 250; i++) {
        seed["acc-a"]!.emails.push({
          id: `a-deep-${i}`,
          mailboxIds: { "a-inbox": true },
          keywords: {},
          subject: `Deep ${i}`,
          receivedAt: new Date(Date.UTC(2025, 0, 1, 0, 0, i)).toISOString(),
          preview: "p",
          blobId: "a-blob1",
        });
      }
    });
    const res = await app.inject({
      url: "/api/mail/inboxes/messages?position=200&limit=50",
      headers: a.headers,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { total: number; items: unknown[] };
    expect(body.total).toBeGreaterThan(250);
    expect(body.items).toHaveLength(50);
  });

  it("reads each account only down to the end of the page, in chunks of at most 200", async () => {
    const { a, app, server } = await setup(0, (seed) => {
      for (let i = 0; i < 250; i++) {
        seed["acc-a"]!.emails.push({
          id: `a-deep-${i}`,
          mailboxIds: { "a-inbox": true },
          keywords: {},
          subject: `Deep ${i}`,
          receivedAt: new Date(Date.UTC(2025, 0, 1, 0, 0, i)).toISOString(),
          preview: "p",
          blobId: "a-blob1",
        });
      }
    });
    const queryLimits = (): number[] =>
      server.requests.flatMap((r) =>
        (
          ((r.body as { methodCalls?: [string, { limit?: number }][] })
            ?.methodCalls ?? []) as [string, { limit?: number }][]
        )
          .filter(([name]) => name === "Email/query")
          .map(([, args]) => args.limit ?? Infinity),
      );
    const get = async (query: string) =>
      (
        await app.inject({
          url: `/api/mail/inboxes/messages${query}`,
          headers: a.headers,
        })
      ).json() as { items: { id: string }[] };

    const first = await get("?position=0&limit=50");
    expect(first.items).toHaveLength(50);
    expect(queryLimits()).toEqual([50]);

    server.requests.length = 0;
    const deep = await get("?position=200&limit=50");
    expect(deep.items).toHaveLength(50);
    const limits = queryLimits();
    expect(Math.max(...limits)).toBeLessThanOrEqual(200);
    expect(limits.reduce((n, l) => n + l, 0)).toBe(250);
    expect(deep.items.map((m) => m.id)).not.toEqual(
      first.items.map((m) => m.id),
    );
  });

  it("accepts the last position the pager can reach and refuses the next one", async () => {
    const { root, app } = await setup();
    const at = (position: number) =>
      app.inject({
        url: `/api/mail/inboxes/messages?position=${position}&limit=50`,
        headers: root.headers,
      });
    expect((await at(1000)).statusCode).toBe(200);
    expect((await at(1001)).statusCode).toBe(400);
  });

  it("keeps the other accounts when one account fails", async () => {
    const { root, app } = await setup(0, (seed) => {
      seed["acc-b"]!.mailboxes = [];
    });
    const res = await app.inject({
      url: "/api/mail/inboxes/messages",
      headers: root.headers,
    });
    expect(res.statusCode).toBe(200);
    expect((res.json() as { items: unknown[] }).items.length).toBeGreaterThan(
      0,
    );
  });
});

describe("archive folder in the folder list", () => {
  const folders = (
    app: FastifyInstance,
    headers: { cookie: string },
    account: string,
  ) => app.inject({ url: `/api/mail/accounts/${account}/mailboxes`, headers });
  type Box = { id: string; name: string; role: string | null };

  it("creates one Archive for an account that has none, once, even under concurrent listings", async () => {
    const { b, app } = await setup();
    const results = await Promise.all(
      Array.from({ length: 5 }, () => folders(app, b.headers, "acc-b")),
    );
    for (const r of results) {
      expect(r.statusCode).toBe(200);
      expect((r.json() as Box[]).some((x) => x.role === "archive")).toBe(true);
    }
    const again = (await folders(app, b.headers, "acc-b")).json() as Box[];
    expect(again.filter((x) => x.role === "archive")).toHaveLength(1);
  });

  it("gives the role to a custom folder named Archives instead of duplicating it", async () => {
    const { b, app } = await setup(0, (seed) => {
      seed["acc-b"]!.mailboxes.push({
        id: "b-custom",
        name: "Archives",
        parentId: null,
        role: null,
        sortOrder: 9,
        isSubscribed: true,
      });
    });
    const boxes = (await folders(app, b.headers, "acc-b")).json() as Box[];
    expect(boxes.filter((x) => /archive/i.test(x.name))).toHaveLength(1);
    expect(boxes.find((x) => x.id === "b-custom")?.role).toBe("archive");
  });
});

describe("closed patch list", () => {
  it("accepts keyword and mailbox patches only", () => {
    for (const k of ALLOWED_KEYWORDS) {
      expect(() =>
        assertClosedPatch({ [`keywords/${k}`]: true }),
      ).not.toThrow();
    }
    expect(() =>
      assertClosedPatch({
        "mailboxIds/a-inbox": true,
        "mailboxIds/a-sent": null,
      }),
    ).not.toThrow();
    for (const bad of [
      { "keywords/$draft": true },
      { "keywords/custom": true },
      { keywords: {} },
      { mailboxIds: { x: true } },
      { "mailboxIds/x/y": true },
      { "mailboxIds/x": false },
      { subject: "x" },
      { "from/0/email": "x@y.z" },
      { blobId: "x" },
    ]) {
      expect(() => assertClosedPatch(bad), JSON.stringify(bad)).toThrow();
    }
  });
});

describe("blob download", () => {
  it("serves bytes as an attachment, never inline, with nosniff", async () => {
    const { a, app } = await setup();
    const res = await app.inject({
      url: "/api/mail/accounts/acc-a/blobs/a-blob1?name=quote.eml",
      headers: a.headers,
    });
    expect(res.statusCode).toBe(200);
    expect(res.body).toBe("Subject: Quote\r\n");
    expect(res.headers["content-disposition"]).toMatch(
      /^attachment; filename="quote\.eml"/,
    );
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["content-security-policy"]).toContain(
      "default-src 'none'",
    );
  });

  it("never sends html or svg as such, even when Stalwart says so", async () => {
    const base = accounts();
    base["acc-a"]!.blobs = {
      h: {
        type: "text/html; charset=utf-8",
        body: "<script>alert(1)</script>",
      },
      s: { type: "image/svg+xml", body: "<svg onload=alert(1)/>" },
      x: { type: "application/xhtml+xml", body: "<html/>" },
      p: { type: "application/pdf", body: "%PDF" },
    };
    const server = await startFakeMailServer({ accounts: base });
    const { app, db } = await makeBareApp(
      { STALWART_INTERNAL_URL: server.origin, STALWART_ADMIN_KEY: server.key },
      { requestsPerMinute: 10_000, authFailuresPerMinute: 10_000 },
    );
    current = { app, db, server };
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, ?, 0)",
    ).run("acc-a", "a@example.test", "user");
    const headers = {
      cookie: `${SESSION_COOKIE}=${app.sessions.create({ subject: "acc-a", email: "a@example.test" })}`,
    };
    await app.ready();
    for (const [id, type] of [
      ["h", "application/octet-stream"],
      ["s", "application/octet-stream"],
      ["x", "application/octet-stream"],
      ["p", "application/pdf"],
    ] as const) {
      const res = await app.inject({
        url: `/api/mail/accounts/acc-a/blobs/${id}`,
        headers,
      });
      expect(res.headers["content-type"], id).toBe(type);
      expect(res.headers["content-disposition"], id).toMatch(/^attachment;/);
      expect(res.headers["x-content-type-options"], id).toBe("nosniff");
    }
  });

  it("answers 404 for a blob of another account on this URL", async () => {
    const { a, app } = await setup();
    const res = await app.inject({
      url: "/api/mail/accounts/acc-a/blobs/b-blob1",
      headers: a.headers,
    });
    expect(res.statusCode).toBe(404);
  });

  it("keeps the file name safe inside the header", () => {
    expect(safeFileName('..\\..\\evil".html\r\nSet-Cookie: x')).not.toMatch(
      /[\r\n"]/,
    );
    expect(safeFileName("")).toBe("attachment");
    const header = attachmentDisposition('a";b\r\n.pdf');
    expect(header).not.toMatch(/[\r\n]/);
    expect(header.startsWith("attachment;")).toBe(true);
  });

  it("escapes RFC 5987 reserved characters in filename*", () => {
    const header = attachmentDisposition("it's (a)*.pdf");
    expect(header).toContain("filename*=UTF-8''it%27s%20%28a%29%2A.pdf");
  });

  it("answers 404, not a service error, when Stalwart refuses a blob with 403", async () => {
    const base = accounts();
    base["acc-a"]!.blobs = {
      f: { type: "text/plain", body: "x", status: 403 },
    };
    const server = await startFakeMailServer({ accounts: base });
    const { app, db } = await makeBareApp(
      { STALWART_INTERNAL_URL: server.origin, STALWART_ADMIN_KEY: server.key },
      { requestsPerMinute: 10_000, authFailuresPerMinute: 10_000 },
    );
    current = { app, db, server };
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, ?, 0)",
    ).run("acc-a", "a@example.test", "user");
    const headers = {
      cookie: `${SESSION_COOKIE}=${app.sessions.create({ subject: "acc-a", email: "a@example.test" })}`,
    };
    await app.ready();
    const res = await app.inject({
      url: "/api/mail/accounts/acc-a/blobs/f",
      headers,
    });
    expect(res.statusCode).toBe(404);
    const next = await app.inject({
      url: "/api/mail/accounts/acc-a/mailboxes",
      headers,
    });
    expect(next.statusCode).toBe(200);
  });
});

describe("folder management", () => {
  const url = (acc: string, id = "") =>
    `/api/mail/accounts/${acc}/mailboxes${id ? `/${id}` : ""}`;

  it("creates, renames, unsubscribes and deletes a folder, each visible in the list", async () => {
    const { app, a } = await setup();
    const names = async () =>
      (await app.inject({ url: url("acc-a"), headers: a.headers })).json();
    const created = await app.inject({
      method: "POST",
      url: url("acc-a"),
      headers: a.headers,
      payload: { name: "Projects" },
    });
    expect(created.statusCode).toBe(201);
    const { id } = created.json();
    expect(
      (await names()).find((m: { id: string }) => m.id === id),
    ).toMatchObject({ name: "Projects", isSubscribed: true });

    expect(
      (
        await app.inject({
          method: "PATCH",
          url: url("acc-a", id),
          headers: a.headers,
          payload: { name: "Deals" },
        })
      ).statusCode,
    ).toBe(204);
    expect(
      (
        await app.inject({
          method: "PATCH",
          url: url("acc-a", id),
          headers: a.headers,
          payload: { isSubscribed: false },
        })
      ).statusCode,
    ).toBe(204);
    expect(
      (await names()).find((m: { id: string }) => m.id === id),
    ).toMatchObject({ name: "Deals", isSubscribed: false });

    expect(
      (
        await app.inject({
          method: "DELETE",
          url: url("acc-a", id),
          headers: a.headers,
        })
      ).statusCode,
    ).toBe(204);
    expect((await names()).some((m: { id: string }) => m.id === id)).toBe(
      false,
    );
  });

  it("refuses to delete a folder that holds messages, with Stalwart's message", async () => {
    const { app, a } = await setup();
    const res = await app.inject({
      method: "DELETE",
      url: url("acc-a", "a-inbox"),
      headers: a.headers,
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().message).toBe("Mailbox is not empty.");
  });

  it("refuses a duplicate name and an empty name", async () => {
    const { app, a } = await setup();
    const dup = await app.inject({
      method: "POST",
      url: url("acc-a"),
      headers: a.headers,
      payload: { name: "Clients" },
    });
    expect(dup.statusCode).toBe(400);
    expect(dup.json().message).toMatch(/already exists/);
    const empty = await app.inject({
      method: "POST",
      url: url("acc-a"),
      headers: a.headers,
      payload: { name: "  " },
    });
    expect(empty.statusCode).toBe(400);
  });

  it("refuses a patch with no field and with a field outside rename and subscribe", async () => {
    const { app, a } = await setup();
    for (const payload of [{}, { role: "trash" }, { parentId: "a-inbox" }]) {
      const res = await app.inject({
        method: "PATCH",
        url: url("acc-a", "a-clients"),
        headers: a.headers,
        payload,
      });
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
    }
  });

  it("cannot touch a folder of another account through one's own URL", async () => {
    const { app, a, server } = await setup();
    const res = await app.inject({
      method: "DELETE",
      url: url("acc-a", "b-clients"),
      headers: a.headers,
    });
    expect(res.statusCode).toBe(404);
    expect(server.accountsAsked).not.toContain("acc-b");
  });
});

describe("authorization on the new routes", () => {
  it("never reaches Stalwart for user A on B's account, on every new route", async () => {
    const { app, a, server } = await setup();
    const calls: [string, string, object?][] = [
      ["GET", "/api/mail/accounts/acc-b/messages"],
      [
        "POST",
        "/api/mail/accounts/acc-b/messages/actions",
        { ids: ["b-m1"], action: "markRead" },
      ],
      ["GET", "/api/mail/accounts/acc-b/blobs/b-blob1"],
      ["POST", "/api/mail/accounts/acc-b/mailboxes", { name: "X" }],
      ["PATCH", "/api/mail/accounts/acc-b/mailboxes/b-clients", { name: "X" }],
      ["DELETE", "/api/mail/accounts/acc-b/mailboxes/b-clients"],
    ];
    for (const [method, url, payload] of calls) {
      const res = await app.inject({
        method: method as "GET",
        url,
        headers: a.headers,
        payload,
      });
      expect(res.statusCode, `${method} ${url}`).toBe(403);
    }
    expect(server.requests).toEqual([]);
  });

  it("stops after a Stalwart 401 on an action, without a retry", async () => {
    const { a, act, server } = await setup();
    server.fail(401);
    const res = await act(a.headers, "acc-a", {
      ids: ["a-m1"],
      action: "markRead",
    });
    expect(res.statusCode).toBe(503);
    expect(server.requests).toHaveLength(1);
  });

  it("describes every new route in OpenAPI", async () => {
    const { app, a } = await setup();
    const paths = (
      await app.inject({ url: "/openapi.json", headers: a.headers })
    ).json().paths;
    expect(
      Object.keys(paths["/api/mail/accounts/{accountId}/messages"]),
    ).toEqual(["get"]);
    expect(
      paths["/api/mail/accounts/{accountId}/messages/actions"].post,
    ).toBeDefined();
    expect(
      paths["/api/mail/accounts/{accountId}/blobs/{blobId}"].get,
    ).toBeDefined();
    expect(
      Object.keys(paths["/api/mail/accounts/{accountId}/mailboxes"]).sort(),
    ).toEqual(["get", "post"]);
    expect(
      Object.keys(
        paths["/api/mail/accounts/{accountId}/mailboxes/{mailboxId}"],
      ).sort(),
    ).toEqual(["delete", "patch"]);
  });
});
