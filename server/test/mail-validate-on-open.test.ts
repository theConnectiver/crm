import { describe, expect, it } from "vitest";
import { authorizeMailIndexer } from "../src/auth/guard.ts";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import { createIndexWriter } from "../src/mail/index/indexWriter.ts";
import { mailScope } from "../src/mail/index/mailScope.ts";
import { defaultMailAccounts } from "./fixtures/jmap-mail-server.ts";
import { feedSetup } from "./mail-feed-helpers.ts";

const mail = (emailId: string) => ({
  emailId,
  receivedAt: 1000,
  direction: "in" as const,
  subject: "indexed",
  from: ["pat@example.test"],
});

async function setup() {
  const t = await feedSetup(defaultMailAccounts());
  const a = t.addUser("a");
  const b = t.addUser("b");
  t.db
    .prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values ('acc-root', 'root@example.test', 'super-admin', 0)",
    )
    .run();
  const headers = (name: string) => ({
    cookie: `${SESSION_COOKIE}=${t.app.sessions.create({ subject: `acc-${name}`, email: `${name}@example.test` })}`,
    "sec-fetch-site": "same-origin",
  });
  const writer = createIndexWriter(t.db, authorizeMailIndexer());
  const open = (
    who: string,
    account: string,
    id: string,
    leaf: "content" | "render" = "content",
  ) =>
    t.app.inject({
      url: `/api/mail/accounts/${account}/messages/${id}/${leaf}`,
      headers: headers(who),
    });
  return { t, a, b, writer, open, scope: mailScope(t.db) };
}

describe("validation on open", () => {
  it("drops the row of a message that answers 404, and the route still answers 404", async () => {
    const { a, b, writer, open, scope } = await setup();
    writer.upsert(a, [mail("ghost")]);
    writer.upsert(b, [mail("ghost")]);

    const res = await open("a", "acc-a", "ghost");

    expect(res.statusCode).toBe(404);
    expect(scope.getMessage(a, "ghost")).toBeNull();
    // Another user's row with the same id is not touched.
    expect(scope.getMessage(b, "ghost")).not.toBeNull();
  });

  it("does the same on the render route", async () => {
    const { a, writer, open, scope } = await setup();
    writer.upsert(a, [mail("ghost")]);

    const res = await open("a", "acc-a", "ghost", "render");

    expect(res.statusCode).toBe(404);
    expect(scope.getMessage(a, "ghost")).toBeNull();
  });

  it("keeps the row of a message that opens", async () => {
    const { a, writer, open, scope } = await setup();
    writer.upsert(a, [mail("a-m1")]);

    const res = await open("a", "acc-a", "a-m1");

    expect(res.statusCode).toBe(200);
    expect(scope.getMessage(a, "a-m1")).not.toBeNull();
  });

  it("lets a user reach only their own index: opening in another account is refused and drops nothing", async () => {
    const { b, writer, open, scope } = await setup();
    writer.upsert(b, [mail("ghost")]);

    const res = await open("a", "acc-b", "ghost");

    expect(res.statusCode).toBe(403);
    expect(scope.getMessage(b, "ghost")).not.toBeNull();
  });

  it("drops the owner's row when the super-admin opens a missing message in that account", async () => {
    const { b, writer, open, scope } = await setup();
    writer.upsert(b, [mail("ghost")]);

    const res = await open("root", "acc-b", "ghost");

    expect(res.statusCode).toBe(404);
    expect(scope.getMessage(b, "ghost")).toBeNull();
  });
});
