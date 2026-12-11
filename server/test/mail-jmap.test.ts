import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import type { Db } from "../src/db/open.ts";
import { makeTestActor } from "./actor-factory.ts";
import { stalwartAs } from "../src/stalwart/admin/index.ts";
import { JmapSetError } from "../src/stalwart/errors.ts";
import {
  downloadBlob,
  getEmails,
  queryEmails,
  updateEmails,
} from "../src/mail/jmap/email.ts";
import { ensureArchive } from "../src/mail/jmap/archive.ts";
import { listMailboxes } from "../src/mail/jmap/mailbox.ts";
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
  // The super-admin's own Stalwart account too: the list the switcher gets comes
  // from Stalwart, not from the CRM users table.
  const server = await startFakeMailServer({
    accounts: {
      ...defaultMailAccounts(),
      "acc-root": { address: "root@example.test", mailboxes: [], emails: [] },
    },
  });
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

const boxes = (acc: string) => `/api/mail/accounts/${acc}/mailboxes`;

describe("mailboxes route", () => {
  it("lists the caller's own folders with counters", async () => {
    const { app, a } = await setup();

    const res = await app.inject({
      url: boxes("acc-a"),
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
      expect.objectContaining({ name: "Archive", role: "archive" }),
    ]);
  });

  it.each(["alreadyExists", "forbidden"])(
    "returns the plain list when Stalwart refuses the Archive create (%s)",
    async (type) => {
      const { app, server, b } = await setup();
      server.failMailboxCreate(type);

      const res = await app.inject({ url: boxes("acc-b"), headers: b.headers });

      expect(res.statusCode).toBe(200);
      expect(res.json().map((m: { id: string }) => m.id)).toEqual([
        "b-inbox",
        "b-clients",
      ]);
    },
  );

  it.each(["serverFail", "method"])(
    "returns the plain list and logs an error when Archive provisioning fails (%s)",
    async (type) => {
      const { app, server, b } = await setup();
      const logged: unknown[] = [];
      const log = app.log as unknown as {
        error: (...a: unknown[]) => void;
      };
      const original = log.error.bind(log);
      app.log.error = ((...a: unknown[]) => {
        logged.push(a);
        return original(...a);
      }) as typeof app.log.error;
      server.failMailboxCreate(type);

      const res = await app.inject({ url: boxes("acc-b"), headers: b.headers });

      expect(res.statusCode).toBe(200);
      expect(res.json().map((m: { id: string }) => m.id)).toEqual([
        "b-inbox",
        "b-clients",
      ]);
      expect(JSON.stringify(logged)).toContain("Archive provisioning failed");
      expect(JSON.stringify(logged)).toContain("acc-b");
    },
  );

  it("lets the super-admin list B's folders (200)", async () => {
    const { app, root } = await setup();

    const res = await app.inject({
      url: boxes("acc-b"),
      headers: root.headers,
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().map((m: { id: string }) => m.id)).toEqual([
      "b-inbox",
      "b-clients",
      "acc-b-f1",
    ]);
  });

  it("answers 401 without a session and with an API token", async () => {
    const { app } = await setup();
    const { token } = app.tokens.create("t", "write");
    for (const url of [boxes("acc-a"), "/api/mail/accounts"]) {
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
      url: boxes("acc-a"),
      headers: a.headers,
    });
    const second = await app.inject({
      url: boxes("acc-a"),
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
    expect(paths).toContain("/api/mail/accounts/{accountId}/mailboxes");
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

  it("shows the super-admin every Stalwart account", async () => {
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
    const admin = stalwartAs(makeTestActor());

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
    const admin = stalwartAs(makeTestActor());
    const found = await queryEmails(admin, "acc-a", { text: "quote" });
    const paged = await queryEmails(admin, "acc-a", { limit: 1, position: 1 });
    expect(found.ids).toEqual(["a-m1"]);
    expect(paged).toMatchObject({ ids: ["a-m1"], total: 2, position: 1 });
  });

  it("throws a set error when a patch is refused", async () => {
    await setup();
    const admin = stalwartAs(makeTestActor());
    await expect(
      updateEmails(admin, "acc-a", { "a-nope": { "keywords/$seen": true } }),
    ).rejects.toBeInstanceOf(JmapSetError);
  });

  it("downloads a blob of the account and refuses an oversized one", async () => {
    await setup();
    const admin = stalwartAs(makeTestActor());
    const blob = await downloadBlob(admin, "acc-a", "a-blob1");
    expect(new TextDecoder().decode(blob.bytes)).toBe("Subject: Quote\r\n");
    expect(blob.contentType).toBe("message/rfc822");
    await expect(admin.downloadBlob("acc-a", "a-blob1", 3)).rejects.toThrow(
      /larger/,
    );
  });
});

describe("ensureArchive", () => {
  it.each(["alreadyExists", "invalidProperties"])(
    "re-reads and returns the existing Archive when the create loses a race (%s)",
    async (type) => {
      const { server } = await setup();
      const admin = stalwartAs(makeTestActor());
      const real = await listMailboxes(admin, "acc-a");
      await ensureArchive(admin, "acc-a", real);
      const stale = real.filter((m) => m.role !== "archive");
      server.failMailboxCreate(type);

      const result = await ensureArchive(admin, "acc-a", stale);

      expect(result.filter((m) => m.role === "archive")).toHaveLength(1);
    },
  );

  it("throws when the create fails for another reason", async () => {
    const { server } = await setup();
    const admin = stalwartAs(makeTestActor());
    const stale = (await listMailboxes(admin, "acc-a")).filter(
      (m) => m.role !== "archive",
    );
    server.failMailboxCreate("forbidden");

    await expect(ensureArchive(admin, "acc-a", stale)).rejects.toMatchObject({
      statusCode: 403,
    });
  });
});
