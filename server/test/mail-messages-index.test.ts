import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import type { Db } from "../src/db/open.ts";
import {
  mailScope,
  type Direction,
  type MailRow,
} from "../src/mail/index/mailScope.ts";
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

const row = (
  emailId: string,
  direction: Direction,
  unread: boolean,
): MailRow => ({
  emailId,
  threadId: null,
  receivedAt: 1_000,
  direction,
  mailboxRole: direction === "out" ? "sent" : "inbox",
  subject: "s",
  hasAttachment: false,
  senderVerified: null,
  unread,
  parties: [],
});

async function setup() {
  const server = await startFakeMailServer({ accounts: defaultMailAccounts() });
  const { app, db } = await makeBareApp(
    { STALWART_INTERNAL_URL: server.origin, STALWART_ADMIN_KEY: server.key },
    { requestsPerMinute: 10_000, authFailuresPerMinute: 10_000 },
  );
  current = { app, db, server };
  const addUser = (n: string, role: "user" | "super-admin") => {
    const email = `${n}@example.test`;
    const id = Number(
      db
        .prepare(
          "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, ?, 0)",
        )
        .run(`acc-${n}`, email, role).lastInsertRowid,
    );
    return {
      id,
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
  const scope = mailScope(db);
  const act = (headers: { cookie: string }, account: string, body: unknown) =>
    app.inject({
      method: "POST",
      url: `/api/mail/accounts/${account}/messages/actions`,
      headers,
      payload: body as object,
    });
  const unread = (userId: number, emailId: string) =>
    scope.listSince(userId, 0, 100).find((r) => r.emailId === emailId)?.unread;
  return { a, b, root, scope, act, unread };
}

describe("message actions keep the index read state in step", () => {
  it("clears unread on markRead and sets it again on markUnread", async () => {
    // Arrange
    const { a, scope, act, unread } = await setup();
    scope.upsertMessages(a.id, [row("a-m1", "in", true)]);

    // Act + Assert
    const read = await act(a.headers, "acc-a", {
      ids: ["a-m1"],
      action: "markRead",
    });
    expect(read.json().updated).toEqual(["a-m1"]);
    expect(unread(a.id, "a-m1")).toBe(false);

    await act(a.headers, "acc-a", { ids: ["a-m1"], action: "markUnread" });
    expect(unread(a.id, "a-m1")).toBe(true);
  });

  it("clears every unread message of a conversation opened in one call", async () => {
    // Arrange
    const { a, scope, act, unread } = await setup();
    scope.upsertMessages(a.id, [
      row("a-m1", "in", true),
      row("a-m2", "in", true),
    ]);

    // Act
    await act(a.headers, "acc-a", {
      ids: ["a-m1", "a-m2"],
      action: "markRead",
    });

    // Assert
    expect(unread(a.id, "a-m1")).toBe(false);
    expect(unread(a.id, "a-m2")).toBe(false);
  });

  it("never makes an outgoing message unread", async () => {
    const { a, scope, act, unread } = await setup();
    scope.upsertMessages(a.id, [row("a-m2", "out", false)]);

    await act(a.headers, "acc-a", { ids: ["a-m2"], action: "markUnread" });

    expect(unread(a.id, "a-m2")).toBe(false);
  });

  it("leaves the index alone for the other actions", async () => {
    const { a, scope, act, unread } = await setup();
    scope.upsertMessages(a.id, [row("a-m1", "in", true)]);

    await act(a.headers, "acc-a", { ids: ["a-m1"], action: "flag" });

    expect(unread(a.id, "a-m1")).toBe(true);
  });

  it("updates the owner of the account, not the caller, and not another user with the same message id", async () => {
    // Arrange: a super-admin reads a message of A; B has a row with the same id.
    const { a, b, root, scope, act, unread } = await setup();
    scope.upsertMessages(a.id, [row("a-m1", "in", true)]);
    scope.upsertMessages(b.id, [row("a-m1", "in", true)]);
    scope.upsertMessages(root.id, [row("a-m1", "in", true)]);

    // Act
    await act(root.headers, "acc-a", { ids: ["a-m1"], action: "markRead" });

    // Assert
    expect(unread(a.id, "a-m1")).toBe(false);
    expect(unread(b.id, "a-m1")).toBe(true);
    expect(unread(root.id, "a-m1")).toBe(true);
  });

  it("does not touch the index when Stalwart refuses the action for another user's account", async () => {
    const { a, b, scope, act, unread } = await setup();
    scope.upsertMessages(b.id, [row("b-m1", "in", true)]);

    const res = await act(a.headers, "acc-b", {
      ids: ["b-m1"],
      action: "markRead",
    });

    expect(res.statusCode).toBe(403);
    expect(unread(b.id, "b-m1")).toBe(true);
  });
});
