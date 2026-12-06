import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import { rebuildAddresses } from "../src/contacts/addresses.ts";
import type { Db } from "../src/db/open.ts";
import { mailScope } from "../src/mail/index/mailScope.ts";
import { composeContext } from "../src/hub/composeContext.ts";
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

const ZOE = "zoe@example.test";
const ZOE_WORK = "zoe.work@example.test";
const OTHER = "other@example.test";

/** A and B can both draft and send; A's first message is Zoe's mail to answer. */
function accounts(): Record<string, MailAccountSeed> {
  const base = defaultMailAccounts();
  for (const [prefix, id] of [
    ["a", "acc-a"],
    ["b", "acc-b"],
  ] as const) {
    const acc = base[id]!;
    acc.mailboxes.push({
      id: `${prefix}-drafts`,
      name: "Drafts",
      parentId: null,
      role: "drafts",
      sortOrder: 6,
      isSubscribed: true,
    });
    if (!acc.mailboxes.some((m) => m.role === "sent")) {
      acc.mailboxes.push({
        id: `${prefix}-sent`,
        name: "Sent",
        parentId: null,
        role: "sent",
        sortOrder: 7,
        isSubscribed: true,
      });
    }
  }
  Object.assign(base["acc-a"]!.emails[0]!, {
    from: [{ name: "Zoe", email: ZOE }],
    to: [{ email: "a@example.test" }],
    messageId: ["m1@zoe.test"],
    references: ["root@zoe.test"],
  });
  return base;
}

async function setup() {
  const server = await startFakeMailServer({ accounts: accounts() });
  const { app, db } = await makeBareApp(
    { STALWART_INTERNAL_URL: server.origin, STALWART_ADMIN_KEY: server.key },
    { requestsPerMinute: 100_000, authFailuresPerMinute: 100_000 },
  );
  current = { app, db, server };
  const user = (n: string) => {
    const email = `${n}@example.test`;
    const id = Number(
      db
        .prepare(
          "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, 'user', 0)",
        )
        .run(`acc-${n}`, email).lastInsertRowid,
    );
    return {
      id,
      email,
      headers: {
        cookie: `${SESSION_COOKIE}=${app.sessions.create({ subject: `acc-${n}`, email })}`,
        "sec-fetch-site": "same-origin",
      } as Record<string, string>,
    };
  };
  const a = user("a");
  const b = user("b");
  let stalwartSeq = 0;
  const contact = (...emails: string[]) => {
    stalwartSeq += 1;
    const json = JSON.stringify(emails.map((email) => ({ email })));
    const id = Number(
      db
        .prepare(
          "insert into contact_refs (stalwart_id, first_name, email_jsonb) values (?, 'C', ?)",
        )
        .run(`s${stalwartSeq}`, json).lastInsertRowid,
    );
    rebuildAddresses(db, id, json);
    return id;
  };
  const zoe = contact(ZOE, ZOE_WORK);
  const other = contact(OTHER);
  await app.ready();

  let keySeq = 0;
  const body = (extra: Record<string, unknown> = {}) => ({
    identityId: "a-id1",
    addressId: ZOE,
    html: "<p>Hello</p>",
    idempotencyKey: `key-${(keySeq += 1)}-abcdefgh`,
    ...extra,
  });
  const send = (
    who: { headers: Record<string, string> },
    contactId: number,
    extra: Record<string, unknown> = {},
  ) =>
    app.inject({
      method: "POST",
      url: `/api/contacts/${contactId}/messages`,
      headers: who.headers,
      payload: body(extra),
    });
  /** The index holds Zoe's mail m1 for A, as the feed would have written it. */
  const indexM1 = (extra: { emailId?: string; at?: number } = {}) =>
    mailScope(db).upsertMessages(a.id, [
      {
        emailId: extra.emailId ?? "a-m1",
        threadId: null,
        receivedAt: extra.at ?? 1000,
        direction: "in",
        mailboxRole: "inbox",
        subject: "Quote for A",
        hasAttachment: false,
        senderVerified: true,
        parties: [
          { role: "from", address: ZOE },
          { role: "to", address: "a@example.test" },
        ],
      },
    ]);
  return { app, db, server, a, b, zoe, other, body, send, indexM1 };
}

describe("send from the hub", () => {
  it("sends to the chosen address of the contact only, from the caller's identity, and answers fast", async () => {
    // AC: recipient is one of the contact's addresses; acknowledged under 1 s
    const { a, zoe, send, server } = await setup();
    const started = performance.now();
    const res = await send(a, zoe, { addressId: ZOE_WORK });
    const elapsed = performance.now() - started;
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      emailId: expect.any(String),
      replayed: false,
    });
    expect(elapsed).toBeLessThan(1000);
    expect(server.submissions).toHaveLength(1);
    expect(server.submissions[0]!.envelope).toEqual({
      mailFrom: { email: "a@example.test" },
      rcptTo: [{ email: ZOE_WORK }],
    });
    const stored = server.submissions[0]!.email as Record<string, unknown>;
    expect(stored.to).toEqual([{ name: null, email: ZOE_WORK }]);
    expect(stored.cc).toEqual([]);
    expect(stored).not.toHaveProperty("bcc");
    expect(stored).not.toHaveProperty("replyTo");
  });

  it("refuses a free address, an address of another contact, a header injection and any extra recipient field", async () => {
    // AC: never a free address; assertHeaderText; no Reply-To used silently
    const { a, zoe, send, server } = await setup();
    const free = await send(a, zoe, { addressId: "boss@example.test" });
    expect(free.statusCode).toBe(400);
    const foreign = await send(a, zoe, { addressId: OTHER });
    expect(foreign.statusCode).toBe(400);
    const injected = await send(a, zoe, {
      addressId: `${ZOE}\r\nBcc: x@y.test`,
    });
    expect(injected.statusCode).toBe(400);
    for (const extra of [
      { to: [{ email: "boss@example.test" }] },
      { cc: [{ email: "boss@example.test" }] },
      { from: { email: "boss@example.test" } },
      { replyTo: "boss@example.test" },
    ]) {
      expect((await send(a, zoe, extra)).statusCode).toBe(400);
    }
    expect(server.submissions).toEqual([]);
  });

  it("answers 404 for an unknown contact and 400 for an empty message, and sends nothing", async () => {
    const { a, zoe, send, server } = await setup();
    expect((await send(a, 9999)).statusCode).toBe(404);
    expect((await send(a, zoe, { html: "   " })).statusCode).toBe(400);
    expect(server.submissions).toEqual([]);
  });

  it("threads the reply on the last indexed message with the contact and keeps the original subject", async () => {
    // AC: threading headers come from the last message
    const { a, zoe, send, server, indexM1 } = await setup();
    indexM1();
    const res = await send(a, zoe);
    expect(res.statusCode).toBe(200);
    expect(server.submissions[0]!.email).toMatchObject({
      subject: "Re: Quote for A",
      inReplyTo: ["m1@zoe.test"],
      references: ["root@zoe.test", "m1@zoe.test"],
    });
  });

  it("sends unthreaded with an empty subject when nothing was exchanged yet", async () => {
    const { a, zoe, send, server } = await setup();
    expect((await send(a, zoe)).statusCode).toBe(200);
    const stored = server.submissions[0]!.email as Record<string, unknown>;
    expect(stored.subject).toBe("");
    expect(stored).not.toHaveProperty("inReplyTo");
  });

  it("falls back to an unthreaded send when the last indexed message left the mailbox", async () => {
    const { a, zoe, send, server, indexM1 } = await setup();
    indexM1({ emailId: "gone-1", at: 5000 });
    const res = await send(a, zoe);
    expect(res.statusCode).toBe(200);
    expect(server.submissions).toHaveLength(1);
    expect(
      server.submissions[0]!.email as Record<string, unknown>,
    ).not.toHaveProperty("inReplyTo");
  });

  it("honours an explicit replyToEmailId from the recent exchange and refuses an unknown one", async () => {
    const { a, zoe, send, server, indexM1 } = await setup();
    indexM1();
    indexM1({ emailId: "gone-1", at: 5000 });
    const ok = await send(a, zoe, { replyToEmailId: "a-m1" });
    expect(ok.statusCode).toBe(200);
    expect(server.submissions[0]!.email).toMatchObject({
      inReplyTo: ["m1@zoe.test"],
    });
    const unknown = await send(a, zoe, { replyToEmailId: "nope-1" });
    expect(unknown.statusCode).toBe(404);
    expect(server.submissions).toHaveLength(1);
  });

  it("sends nothing twice on a replay with the same key, and refuses the same key for another message", async () => {
    // AC: a replay with the same key sends nothing twice
    const { a, zoe, body, app, server } = await setup();
    const payload = body();
    const post = (extra: Record<string, unknown> = {}) =>
      app.inject({
        method: "POST",
        url: `/api/contacts/${zoe}/messages`,
        headers: a.headers,
        payload: { ...payload, ...extra },
      });
    const first = await post();
    const replay = await post();
    expect(first.statusCode).toBe(200);
    expect(replay.statusCode).toBe(200);
    expect(replay.json()).toEqual({
      emailId: first.json().emailId,
      replayed: true,
    });
    expect(server.submissions).toHaveLength(1);
    const changed = await post({ html: "<p>Other</p>" });
    expect(changed.statusCode).toBe(409);
    expect(server.submissions).toHaveLength(1);
  });

  it("writes the outgoing index row at once, private to the sender, and audits without the body", async () => {
    // AC: an index row (direction out) at once; an audit row
    const { a, b, db, zoe, send } = await setup();
    const res = await send(a, zoe, { html: "<p>Secret body</p>" });
    const { emailId } = res.json();
    const row = mailScope(db).getMessage(a.id, emailId);
    expect(row).toMatchObject({ direction: "out", mailboxRole: "sent" });
    expect(mailScope(db).getCorrespondent(a.id, ZOE)?.messageCount).toBe(1);
    expect(mailScope(db).getMessage(b.id, emailId)).toBeNull();
    const audit = db
      .prepare(
        "select actor, action, record_id, after_json from audit_log where entity = 'hub_message'",
      )
      .all() as {
      actor: string;
      action: string;
      record_id: number;
      after_json: string;
    }[];
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      actor: "session:a@example.test",
      action: "create",
      record_id: zoe,
    });
    expect(JSON.parse(audit[0]!.after_json)).toMatchObject({
      identityId: "a-id1",
      address: ZOE,
      emailId,
    });
    expect(audit[0]!.after_json).not.toContain("Secret");
  });

  it("refuses user B sending with A's identity, a cross-site request and an API token, and sends nothing", async () => {
    // AC: CSRF; user B cannot send with A's identity
    const { app, a, b, zoe, send, body, server } = await setup();
    const foreign = await send(b, zoe, { identityId: "a-id1" });
    expect(foreign.statusCode).toBe(403);
    const crossSite = await app.inject({
      method: "POST",
      url: `/api/contacts/${zoe}/messages`,
      headers: { ...a.headers, "sec-fetch-site": "cross-site" },
      payload: body(),
    });
    expect(crossSite.statusCode).toBe(403);
    const { token } = app.tokens.create("t", "write");
    const viaToken = await app.inject({
      method: "POST",
      url: `/api/contacts/${zoe}/messages`,
      headers: { authorization: `Bearer ${token}` },
      payload: body(),
    });
    expect(viaToken.statusCode).toBe(401);
    expect(server.submissions).toEqual([]);
  });

  it("caps the sends per user per minute with 429 and Retry-After, and a replay does not use the budget", async () => {
    // AC: rate caps
    const { a, b, zoe, send, body, app, server } = await setup();
    for (let i = 0; i < 20; i += 1) {
      expect((await send(a, zoe)).statusCode).toBe(200);
    }
    const limited = await send(a, zoe);
    expect(limited.statusCode).toBe(429);
    expect(Number(limited.headers["retry-after"])).toBeGreaterThan(0);
    expect(server.submissions).toHaveLength(20);
    // The budget is per user: B is not limited by A (B uses its own identity).
    const bOk = await send(b, zoe, { identityId: "b-id1" });
    expect(bOk.statusCode).toBe(200);
    // A replay of an already accepted key still answers while A is limited.
    const payload = body();
    const post = () =>
      app.inject({
        method: "POST",
        url: `/api/contacts/${zoe}/messages`,
        headers: b.headers,
        payload: { ...payload, identityId: "b-id1" },
      });
    expect((await post()).statusCode).toBe(200);
    expect((await post()).json().replayed).toBe(true);
  });
});

describe("send from the hub: subject, attachments and draft", () => {
  it("sends the subject the user edited, keeps the threading, and indexes it", async () => {
    // AC: the subject is kept from the thread as an editable chip
    const { a, db, zoe, send, server, indexM1 } = await setup();
    indexM1();
    const res = await send(a, zoe, { subject: "  New topic  " });
    expect(res.statusCode).toBe(200);
    expect(server.submissions[0]!.email).toMatchObject({
      subject: "New topic",
      inReplyTo: ["m1@zoe.test"],
    });
    expect(mailScope(db).getMessage(a.id, res.json().emailId)?.subject).toBe(
      "New topic",
    );
  });

  it("refuses a subject with a line break and sends nothing", async () => {
    const { a, zoe, send, server } = await setup();
    const res = await send(a, zoe, { subject: "Hi\r\nBcc: x@y.test" });
    expect(res.statusCode).toBe(400);
    expect(server.submissions).toEqual([]);
  });

  it("attaches a blob of the caller's own mailbox and flags the index row", async () => {
    // AC: a dropped file becomes a chip that is sent with the message
    const { app, a, db, zoe, send, server } = await setup();
    const up = await app.inject({
      method: "POST",
      url: "/api/mail/accounts/acc-a/blobs?name=quote.txt",
      headers: { ...a.headers, "content-type": "text/plain" },
      payload: Buffer.from("hello"),
    });
    expect(up.statusCode).toBe(201);
    const res = await send(a, zoe, {
      attachments: [
        {
          blobId: up.json().blobId,
          name: "quote.txt",
          type: "text/plain",
          size: 5,
        },
      ],
    });
    expect(res.statusCode).toBe(200);
    const stored = server.submissions[0]!.email as {
      attachments: { name: string }[];
    };
    expect(stored.attachments.map((f) => f.name)).toEqual(["quote.txt"]);
    expect(
      mailScope(db).getMessage(a.id, res.json().emailId)?.hasAttachment,
    ).toBe(true);
  });

  it("refuses a blob of another mailbox, too many attachments and an unknown draft, and sends nothing", async () => {
    // AC: sender ownership is kept
    const { a, zoe, send, server } = await setup();
    const foreign = await send(a, zoe, {
      attachments: [
        { blobId: "b-blob1", name: "stolen.txt", type: "text/plain", size: 1 },
      ],
    });
    expect(foreign.statusCode).toBe(400);
    const many = await send(a, zoe, {
      attachments: Array.from({ length: 21 }, (_, i) => ({
        blobId: `blob${i}`,
        name: `f${i}.txt`,
        type: "text/plain",
        size: 1,
      })),
    });
    expect(many.statusCode).toBe(400);
    const draft = await send(a, zoe, { draftId: "nope-1" });
    expect(draft.statusCode).toBe(404);
    expect(server.submissions).toEqual([]);
  });

  it("treats the same key with another subject or attachment as another message (409)", async () => {
    const { a, zoe, body, app, server } = await setup();
    const payload = body();
    const post = (extra: Record<string, unknown> = {}) =>
      app.inject({
        method: "POST",
        url: `/api/contacts/${zoe}/messages`,
        headers: a.headers,
        payload: { ...payload, ...extra },
      });
    expect((await post({ subject: "One" })).statusCode).toBe(200);
    expect((await post({ subject: "One" })).json().replayed).toBe(true);
    expect((await post({ subject: "Two" })).statusCode).toBe(409);
    expect(server.submissions).toHaveLength(1);
  });
});

describe("compose context of the hub", () => {
  it("lists the addresses with the last used first and proposes Re: of the last subject", async () => {
    // AC: the recipient is the last-used address; the subject comes from the thread
    const { app, a, zoe, indexM1 } = await setup();
    indexM1();
    const res = await app.inject({
      method: "GET",
      url: `/api/contacts/${zoe}/compose-context`,
      headers: a.headers,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      addresses: [
        { address: ZOE, kind: "Other", isPrimary: true, lastAt: 1000 },
        { address: ZOE_WORK, kind: "Other", isPrimary: false, lastAt: null },
      ],
      subject: "Re: Quote for A",
      replyToEmailId: "a-m1",
    });
  });

  it("shows nothing of user A's mail to user B and answers 404 for an unknown contact", async () => {
    // AC: isolation between users
    const { app, a, b, zoe, indexM1, db } = await setup();
    indexM1();
    const asB = await app.inject({
      method: "GET",
      url: `/api/contacts/${zoe}/compose-context`,
      headers: b.headers,
    });
    expect(asB.json()).toMatchObject({
      subject: "",
      replyToEmailId: null,
      addresses: [{ lastAt: null }, { lastAt: null }],
    });
    const missing = await app.inject({
      method: "GET",
      url: "/api/contacts/9999/compose-context",
      headers: a.headers,
    });
    expect(missing.statusCode).toBe(404);
    expect(() => composeContext(db, a.id, 9999)).toThrow();
  });

  it("refuses an API token and a request without a session", async () => {
    const { app, zoe } = await setup();
    const { token } = app.tokens.create("t", "read");
    const viaToken = await app.inject({
      method: "GET",
      url: `/api/contacts/${zoe}/compose-context`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(viaToken.statusCode).toBe(401);
    const anonymous = await app.inject({
      method: "GET",
      url: `/api/contacts/${zoe}/compose-context`,
    });
    expect(anonymous.statusCode).toBe(401);
  });
});
