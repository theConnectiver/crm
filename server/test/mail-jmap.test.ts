import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import type { Db } from "../src/db/open.ts";
import { authorizeOperator } from "../src/auth/guard.ts";
import { stalwartAs } from "../src/stalwart/admin/index.ts";
import { JmapSetError } from "../src/stalwart/errors.ts";
import {
  downloadBlob,
  getEmails,
  queryEmails,
  updateEmails,
} from "../src/mail/jmap/email.ts";
import { makeBareApp } from "./helpers.ts";
import {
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
  const server = await startFakeMailServer();
  const { app, db } = await makeBareApp(
    {
      STALWART_INTERNAL_URL: server.origin,
      STALWART_ADMIN_KEY: server.key,
    },
    { requestsPerMinute: 10_000, authFailuresPerMinute: 10_000 },
  );
  current = { app, db, server };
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
  return { app, server, a, b, root };
}

describe("mailboxes route", () => {
  it("lists the caller's own folders with counters", async () => {
    const { app, a } = await setup();

    const res = await app.inject({
      url: "/api/mail/mailboxes",
      headers: a.headers,
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([
      expect.objectContaining({
        id: "a-inbox",
        name: "Inbox",
        role: "inbox",
        totalEmails: 2,
        unreadEmails: 1,
      }),
      expect.objectContaining({ id: "a-sent", role: "sent" }),
    ]);
  });

  it("accepts a user naming their own account", async () => {
    const { app, a } = await setup();
    const res = await app.inject({
      url: "/api/mail/mailboxes?account=acc-a",
      headers: a.headers,
    });
    expect(res.statusCode).toBe(200);
  });

  it("refuses user A asking for B's folders (403) without calling Stalwart for B", async () => {
    const { app, server, a } = await setup();

    const res = await app.inject({
      url: "/api/mail/mailboxes?account=acc-b",
      headers: a.headers,
    });

    expect(res.statusCode).toBe(403);
    expect(JSON.stringify(res.json())).not.toContain("b-inbox");
    expect(server.accountsAsked).not.toContain("acc-b");
  });

  it("refuses a user asking for the super-admin's or an unknown account (403)", async () => {
    const { app, a } = await setup();
    for (const account of ["acc-root", "acc-nobody"]) {
      const res = await app.inject({
        url: `/api/mail/mailboxes?account=${account}`,
        headers: a.headers,
      });
      expect(res.statusCode, account).toBe(403);
    }
  });

  it("lets the super-admin list B's folders (200)", async () => {
    const { app, root } = await setup();

    const res = await app.inject({
      url: "/api/mail/mailboxes?account=acc-b",
      headers: root.headers,
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().map((m: { id: string }) => m.id)).toEqual([
      "b-inbox",
      "b-clients",
    ]);
  });

  it("answers 404 to the super-admin for an account that is not a CRM user, without calling Stalwart", async () => {
    const { app, server, root } = await setup();
    const res = await app.inject({
      url: "/api/mail/mailboxes?account=acc-nobody",
      headers: root.headers,
    });
    expect(res.statusCode).toBe(404);
    expect(server.accountsAsked).toEqual([]);
  });

  it("answers 401 without a session and with an API token", async () => {
    const { app } = await setup();
    const { token } = app.tokens.create("t", "write");
    for (const url of ["/api/mail/mailboxes", "/api/mail/accounts"]) {
      expect((await app.inject({ url })).statusCode, url).toBe(401);
      expect(
        (
          await app.inject({
            url,
            headers: { authorization: `Bearer ${token}` },
          })
        ).statusCode,
        url,
      ).toBe(401);
    }
  });

  it("stops every Stalwart call after one 401 (no retry, no second attempt)", async () => {
    const { app, server, a } = await setup();
    server.fail(401);

    const first = await app.inject({
      url: "/api/mail/mailboxes",
      headers: a.headers,
    });
    const second = await app.inject({
      url: "/api/mail/mailboxes",
      headers: a.headers,
    });

    expect(first.statusCode).toBe(503);
    expect(second.statusCode).toBe(503);
    expect(server.requests).toHaveLength(1);
    expect(JSON.stringify([first.json(), second.json()])).not.toContain(
      server.key,
    );
  });

  it("describes both routes in OpenAPI", async () => {
    const { app, a } = await setup();
    const res = await app.inject({ url: "/openapi.json", headers: a.headers });
    const paths = Object.keys(res.json().paths);
    expect(paths).toContain("/api/mail/mailboxes");
    expect(paths).toContain("/api/mail/accounts");
  });
});

describe("mail accounts route", () => {
  it("shows a user only themselves", async () => {
    const { app, a } = await setup();
    const res = await app.inject({
      url: "/api/mail/accounts",
      headers: a.headers,
    });
    expect(res.json()).toEqual([
      { accountId: "acc-a", email: "a@example.test" },
    ]);
  });

  it("shows the super-admin every CRM user", async () => {
    const { app, root } = await setup();
    const res = await app.inject({
      url: "/api/mail/accounts",
      headers: root.headers,
    });
    expect(res.json().map((x: { accountId: string }) => x.accountId)).toEqual([
      "acc-a",
      "acc-b",
      "acc-root",
    ]);
  });
});

describe("JMAP Mail client through stalwartAs", () => {
  it("queries, reads and flags emails of the target account only", async () => {
    await setup();
    const admin = stalwartAs(authorizeOperator());

    const page = await queryEmails(admin, "acc-a", { mailboxId: "a-inbox" });
    const emails = await getEmails(admin, "acc-a", page.ids);
    await updateEmails(admin, "acc-a", {
      "a-m1": { "keywords/$seen": true },
    });
    const [after] = await getEmails(admin, "acc-a", ["a-m1"], ["keywords"]);

    expect(page).toMatchObject({ ids: ["a-m2", "a-m1"], total: 2 });
    expect(emails.map((e) => e.subject)).toEqual([
      "Invoice for A",
      "Quote for A",
    ]);
    expect(after?.keywords).toEqual({ $seen: true });
    expect(await getEmails(admin, "acc-a", ["b-m1"])).toEqual([]);
  });

  it("filters by text and pages the result", async () => {
    await setup();
    const admin = stalwartAs(authorizeOperator());
    const found = await queryEmails(admin, "acc-a", { text: "quote" });
    const paged = await queryEmails(admin, "acc-a", { limit: 1, position: 1 });
    expect(found.ids).toEqual(["a-m1"]);
    expect(paged).toMatchObject({ ids: ["a-m1"], total: 2, position: 1 });
  });

  it("throws a set error when a patch is refused", async () => {
    await setup();
    const admin = stalwartAs(authorizeOperator());
    await expect(
      updateEmails(admin, "acc-a", { "a-nope": { "keywords/$seen": true } }),
    ).rejects.toBeInstanceOf(JmapSetError);
  });

  it("downloads a blob of the account and refuses an oversized one", async () => {
    await setup();
    const admin = stalwartAs(authorizeOperator());
    const blob = await downloadBlob(admin, "acc-a", "a-blob1");
    expect(new TextDecoder().decode(blob.bytes)).toBe("Subject: Quote\r\n");
    expect(blob.contentType).toBe("message/rfc822");
    await expect(admin.downloadBlob("acc-a", "a-blob1", 3)).rejects.toThrow(
      /larger/,
    );
  });
});
