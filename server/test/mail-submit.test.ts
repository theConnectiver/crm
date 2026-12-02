import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import type { Db } from "../src/db/open.ts";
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

/** A and B can both draft and send; A's first message is a rich message to answer. */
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
  const m1 = base["acc-a"]!.emails[0]!;
  Object.assign(m1, {
    from: [{ name: "Zoe", email: "zoe@example.test" }],
    to: [{ email: "a@example.test" }, { email: "carl@example.test" }],
    cc: [{ email: "dana@example.test" }],
    messageId: ["m1@zoe.test"],
    references: ["root@zoe.test"],
    htmlBody: [{ partId: "p1", type: "text/html" }],
    textBody: [{ partId: "p1", type: "text/html" }],
    bodyValues: { p1: { value: "<p>Hello <b>A</b></p><script>x()</script>" } },
    attachments: [
      { blobId: "a-blob1", name: "quote.txt", type: "text/plain", size: 16 },
    ],
  });
  return base;
}

async function setup() {
  const server = await startFakeMailServer({ accounts: accounts() });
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
      cookie: `${SESSION_COOKIE}=${app.sessions.create({ subject: `acc-${n}`, email })}`,
      "sec-fetch-site": "same-origin",
    };
  };
  const a = addUser("a", "user");
  const b = addUser("b", "user");
  const root = addUser("root", "super-admin");
  await app.ready();
  const base = (account: string) => `/api/mail/accounts/${account}`;
  const get = (headers: Record<string, string>, url: string) =>
    app.inject({ method: "GET", url, headers });
  const post = (
    headers: Record<string, string>,
    url: string,
    payload: unknown,
  ) => app.inject({ method: "POST", url, headers, payload: payload as object });
  const message = (extra: Record<string, unknown> = {}) => ({
    identityId: "a-id1",
    to: [{ email: "b@example.test" }],
    subject: "Hello",
    html: "<p>Body</p>",
    ...extra,
  });
  const sentOf = (account: string, box: string) =>
    server.account(account).emails.filter((e) => e.mailboxIds[box]);
  return { app, db, server, a, b, root, base, get, post, message, sentOf };
}

describe("identities", () => {
  it("lists the identities of the account of the URL, with limits and sanitized signatures", async () => {
    const { a, get, base } = await setup();
    const res = await get(a, `${base("acc-a")}/identities`);
    expect(res.statusCode).toBe(200);
    expect(res.json().identities.map((i: { id: string }) => i.id)).toEqual([
      "a-id1",
      "a-id2",
    ]);
    expect(res.json().limits).toEqual({
      attachmentMaxBytes: 25 * 1024 * 1024,
      maxRecipients: 100,
      maxAttachments: 20,
    });
    expect(res.json().identities[1].signatureHtml).toBe(
      "<p>The sales team</p>",
    );
  });
});

describe("sender", () => {
  it("sends from an identity: the recipient receives it and the copy is in Sent, not in Drafts", async () => {
    const { a, post, base, server, sentOf } = await setup();
    const res = await post(a, `${base("acc-a")}/send`, {
      identityId: "a-id1",
      to: [{ email: "b@example.test", name: "Bea" }],
      subject: "Quote",
      html: "<p>Hello <b>Bea</b></p>",
    });
    expect(res.statusCode).toBe(200);
    expect(server.submissions).toHaveLength(1);
    expect(server.submissions[0]!.envelope).toEqual({
      mailFrom: { email: "a@example.test" },
      rcptTo: [{ email: "b@example.test" }],
    });
    const received = server
      .account("acc-b")
      .emails.filter((e) => e.subject === "Quote");
    expect(received).toHaveLength(1);
    expect(received[0]!.from).toEqual([
      { name: "Account A", email: "a@example.test" },
    ]);
    const sent = sentOf("acc-a", "a-sent");
    expect(sent.map((e) => e.id)).toEqual([res.json().id]);
    expect(sent[0]!.keywords).toEqual({ $seen: true });
    expect(sentOf("acc-a", "a-drafts")).toEqual([]);
  });

  it("refuses an identity of another account and a free `from`, and sends nothing", async () => {
    const { a, post, base, server, message } = await setup();
    const other = await post(
      a,
      `${base("acc-a")}/send`,
      message({ identityId: "b-id1" }),
    );
    expect(other.statusCode).toBe(403);
    const unknown = await post(
      a,
      `${base("acc-a")}/send`,
      message({ identityId: "nope" }),
    );
    expect(unknown.statusCode).toBe(403);
    const free = await post(a, `${base("acc-a")}/send`, {
      ...message(),
      from: { email: "boss@example.test" },
    });
    expect(free.statusCode).toBe(400);
    expect(server.submissions).toEqual([]);
    expect(server.account("acc-a").emails).toHaveLength(2);
  });

  it("lets the server refuse a sender the identity list did not hold", async () => {
    const { a, post, base, server, message } = await setup();
    server.failSubmission("forbiddenFrom");
    const res = await post(a, `${base("acc-a")}/send`, message());
    expect(res.statusCode).toBe(403);
    expect(res.json().message).toBe("You cannot send from this address.");
  });

  it("lets the super-admin send from another mailbox with that mailbox's identities only", async () => {
    const { root, post, base, server, message } = await setup();
    const own = await post(
      root,
      `${base("acc-b")}/send`,
      message({ identityId: "b-id1", to: [{ email: "a@example.test" }] }),
    );
    expect(own.statusCode).toBe(200);
    expect(server.submissions[0]).toMatchObject({
      accountId: "acc-b",
      envelope: { mailFrom: { email: "b@example.test" } },
    });
    const foreign = await post(
      root,
      `${base("acc-b")}/send`,
      message({ identityId: "a-id1" }),
    );
    expect(foreign.statusCode).toBe(403);
  });

  it("answers success when the steps after the submission fail: the message left, a retry would send it twice", async () => {
    const { a, post, base, server, message } = await setup();
    server.failAfterSubmission("Email/get", "Email/set");
    const res = await post(
      a,
      `${base("acc-a")}/send`,
      message({
        to: [{ email: "zoe@example.test" }],
        reply: { emailId: "a-m1", mode: "reply" },
      }),
    );
    expect(res.statusCode).toBe(200);
    expect(res.json().submissionId).toBeTruthy();
    expect(server.submissions).toHaveLength(1);
  });

  it("keeps the failed attempt out of the mailbox when the submission is refused", async () => {
    const { a, post, base, server, message } = await setup();
    server.failSubmission("tooManyRecipients");
    const res = await post(a, `${base("acc-a")}/send`, message());
    expect(res.statusCode).toBe(400);
    expect(server.account("acc-a").emails).toHaveLength(2);
  });

  it("needs a Drafts and a Sent folder, and says which is missing", async () => {
    const seeds = accounts();
    seeds["acc-a"]!.mailboxes = seeds["acc-a"]!.mailboxes.filter(
      (m) => m.role !== "sent",
    );
    const server = await startFakeMailServer({ accounts: seeds });
    const { app, db } = await makeBareApp({
      STALWART_INTERNAL_URL: server.origin,
      STALWART_ADMIN_KEY: server.key,
    });
    current = { app, db, server };
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values ('acc-a', 'a@example.test', 'user', 0)",
    ).run();
    const cookie = `${SESSION_COOKIE}=${app.sessions.create({ subject: "acc-a", email: "a@example.test" })}`;
    const res = await app.inject({
      method: "POST",
      url: "/api/mail/accounts/acc-a/send",
      headers: { cookie, "sec-fetch-site": "same-origin" },
      payload: { identityId: "a-id1", to: [{ email: "b@example.test" }] },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().message).toBe("This mailbox has no Sent folder.");
    expect(server.submissions).toEqual([]);
  });
});

describe("recipients and headers", () => {
  it("never shows a Bcc to a recipient: it travels in the envelope only", async () => {
    const { a, post, base, server, message } = await setup();
    const res = await post(
      a,
      `${base("acc-a")}/send`,
      message({
        to: [{ email: "b@example.test" }],
        bcc: [{ email: "secret@example.test" }],
      }),
    );
    expect(res.statusCode).toBe(200);
    const [submission] = server.submissions;
    expect(submission!.envelope.rcptTo).toEqual([
      { email: "b@example.test" },
      { email: "secret@example.test" },
    ]);
    expect(submission!.email).not.toHaveProperty("bcc");
    const delivered = server.account("acc-b").emails.at(-1)!;
    expect(JSON.stringify(delivered)).not.toContain("secret@example.test");
  });

  it("keeps the Bcc in a draft, which only its owner reads", async () => {
    const { a, post, get, base, message } = await setup();
    const saved = await post(
      a,
      `${base("acc-a")}/drafts`,
      message({ bcc: [{ email: "secret@example.test" }] }),
    );
    const draft = await get(a, `${base("acc-a")}/drafts/${saved.json().id}`);
    expect(draft.json().bcc).toEqual([{ email: "secret@example.test" }]);
  });

  it("accepts 100 recipients and refuses 101, over To, Cc and Bcc together", async () => {
    const { a, post, base, server, message } = await setup();
    const people = (from: number, count: number) =>
      Array.from({ length: count }, (_, i) => ({
        email: `p${from + i}@example.test`,
      }));
    const ok = await post(
      a,
      `${base("acc-a")}/send`,
      message({ to: people(0, 50), cc: people(50, 30), bcc: people(80, 20) }),
    );
    expect(ok.statusCode).toBe(200);
    const tooMany = await post(
      a,
      `${base("acc-a")}/send`,
      message({ to: people(0, 50), cc: people(50, 30), bcc: people(80, 21) }),
    );
    expect(tooMany.statusCode).toBe(400);
    expect(tooMany.json().message).toMatch(/at most 100/);
    expect(server.submissions).toHaveLength(1);
  });

  it("refuses a message with no recipient, and a malformed address", async () => {
    const { a, post, base, message, server } = await setup();
    expect(
      (await post(a, `${base("acc-a")}/send`, message({ to: [] }))).statusCode,
    ).toBe(400);
    expect(
      (
        await post(
          a,
          `${base("acc-a")}/send`,
          message({ to: [{ email: "not an address" }] }),
        )
      ).statusCode,
    ).toBe(400);
    expect(server.submissions).toEqual([]);
  });

  it("refuses a line break in the subject, an address or a name: no header can be injected", async () => {
    const { a, post, base, message, server } = await setup();
    for (const extra of [
      { subject: "Hi\r\nBcc: x@example.test" },
      { subject: "Hi\nBcc: x@example.test" },
      { to: [{ email: "b@example.test\r\nBcc: x@example.test" }] },
      { to: [{ email: "b@example.test", name: "Eve\r\nBcc: x@example.test" }] },
    ]) {
      const res = await post(a, `${base("acc-a")}/send`, message(extra));
      expect(res.statusCode, JSON.stringify(extra)).toBe(400);
      const draft = await post(a, `${base("acc-a")}/drafts`, message(extra));
      expect(draft.statusCode, JSON.stringify(extra)).toBe(400);
    }
    expect(server.submissions).toEqual([]);
    expect(server.account("acc-a").emails).toHaveLength(2);
  });
});

describe("rich text", () => {
  it("sanitizes the HTML before it is sent and attaches a text version", async () => {
    const { a, post, base, server, message } = await setup();
    const res = await post(
      a,
      `${base("acc-a")}/send`,
      message({
        html: '<p onclick="x()">Hi <b>there</b></p><script>steal()</script><a href="javascript:alert(1)">go</a><img src=x onerror=y()>',
      }),
    );
    expect(res.statusCode).toBe(200);
    const sent = server.submissions[0]!.email as {
      bodyValues: Record<string, { value: string }>;
    };
    expect(sent.bodyValues.html!.value).toBe("<p>Hi <b>there</b></p><a>go</a>");
    expect(sent.bodyValues.text!.value).toBe("Hi there\ngo");
  });
});

describe("attachments", () => {
  const upload = (
    h: Record<string, string>,
    app: FastifyInstance,
    account: string,
    bytes: Buffer,
    name = "data.bin",
  ) =>
    app.inject({
      method: "POST",
      url: `/api/mail/accounts/${account}/blobs?name=${encodeURIComponent(name)}`,
      headers: { ...h, "content-type": "application/octet-stream" },
      payload: bytes,
    });

  it("sends a 5 MB attachment that arrives intact", async () => {
    const { app, a, post, base, server, message } = await setup();
    const bytes = Buffer.alloc(5 * 1024 * 1024);
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31 + 7) % 256;
    const up = await upload(a, app, "acc-a", bytes, "report.bin");
    expect(up.statusCode).toBe(201);
    expect(up.json()).toMatchObject({
      name: "report.bin",
      size: bytes.length,
    });
    const res = await post(
      a,
      `${base("acc-a")}/send`,
      message({
        attachments: [
          {
            blobId: up.json().blobId,
            name: "report.bin",
            type: "application/octet-stream",
            size: up.json().size,
          },
        ],
      }),
    );
    expect(res.statusCode).toBe(200);
    const received = server
      .account("acc-b")
      .emails.find((e) => e.subject === "Hello")!;
    const [file] = received.attachments as { blobId: string; name: string }[];
    expect(file!.name).toBe("report.bin");
    const stored = server.account("acc-b").blobs![file!.blobId]!;
    expect(stored.bytes!.equals(bytes)).toBe(true);
  });

  it("refuses a file over the limit with a clear message, before anything reaches Stalwart", async () => {
    const { app, a, server } = await setup();
    const res = await upload(
      a,
      app,
      "acc-a",
      Buffer.alloc(25 * 1024 * 1024 + 1),
    );
    expect(res.statusCode).toBe(413);
    expect(res.json().message).toBe("Attachment larger than 25 MB.");
    expect(server.uploads.get("acc-a")).toBeUndefined();
  });

  it("takes the limit from the configuration", async () => {
    const server = await startFakeMailServer({ accounts: accounts() });
    const { app, db } = await makeBareApp({
      STALWART_INTERNAL_URL: server.origin,
      STALWART_ADMIN_KEY: server.key,
      MAIL_ATTACHMENT_MAX_BYTES: String(2 * 1024 * 1024),
    });
    current = { app, db, server };
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values ('acc-a', 'a@example.test', 'user', 0)",
    ).run();
    const headers = {
      cookie: `${SESSION_COOKIE}=${app.sessions.create({ subject: "acc-a", email: "a@example.test" })}`,
      "sec-fetch-site": "same-origin",
    };
    expect(
      (await upload(headers, app, "acc-a", Buffer.alloc(2 * 1024 * 1024)))
        .statusCode,
    ).toBe(201);
    const over = await upload(
      headers,
      app,
      "acc-a",
      Buffer.alloc(2 * 1024 * 1024 + 1),
    );
    expect(over.statusCode).toBe(413);
    expect(over.json().message).toBe("Attachment larger than 2 MB.");
    const limits = await app.inject({
      url: "/api/mail/accounts/acc-a/identities",
      headers,
    });
    expect(limits.json().limits.attachmentMaxBytes).toBe(2 * 1024 * 1024);
  });

  it("refuses attachments whose declared sizes add up past the limit, and an empty file", async () => {
    const { app, a, post, base, message, server } = await setup();
    const file = (n: number) => ({
      blobId: `blob${n}`,
      name: "x.bin",
      type: "application/octet-stream",
      size: 14 * 1024 * 1024,
    });
    const res = await post(
      a,
      `${base("acc-a")}/send`,
      message({ attachments: [file(1), file(2)] }),
    );
    expect(res.statusCode).toBe(413);
    expect((await upload(a, app, "acc-a", Buffer.alloc(0))).statusCode).toBe(
      400,
    );
    expect(server.submissions).toEqual([]);
  });

  it("measures the attachment total on the real blobs, not on the declared sizes", async () => {
    const { app, a, post, base, message, server, sentOf } = await setup();
    const big = Buffer.alloc(14 * 1024 * 1024, 1);
    const one = await upload(a, app, "acc-a", big);
    const two = await upload(a, app, "acc-a", big);
    const lying = (blobId: string) => ({
      blobId,
      name: "x.bin",
      type: "application/octet-stream",
      size: 0,
    });
    const attachments = [lying(one.json().blobId), lying(two.json().blobId)];
    for (const route of ["send", "drafts"]) {
      const res = await post(
        a,
        `${base("acc-a")}/${route}`,
        message({ attachments }),
      );
      expect(res.statusCode, route).toBe(413);
    }
    expect(server.submissions).toEqual([]);
    // The refused copies are not left behind in Drafts or Sent.
    expect(server.account("acc-a").emails).toHaveLength(2);
    expect(sentOf("acc-a", "a-sent")).toHaveLength(0);
  });

  it("answers a blob that does not belong to the account as unavailable", async () => {
    const { a, post, base, message, server } = await setup();
    const res = await post(
      a,
      `${base("acc-a")}/send`,
      message({
        attachments: [
          {
            blobId: "b-blob1",
            name: "stolen.txt",
            type: "text/plain",
            size: 1,
          },
        ],
      }),
    );
    expect(res.statusCode).toBe(400);
    expect(server.submissions).toEqual([]);
  });

  it("makes the file name safe and the content type a plain media type", async () => {
    const { app, a, post, base, message, server } = await setup();
    const up = await upload(
      a,
      app,
      "acc-a",
      Buffer.from("hello"),
      '../../etc/pass"wd.txt',
    );
    expect(up.json().name).toBe("passwd.txt");
    await post(
      a,
      `${base("acc-a")}/send`,
      message({
        attachments: [
          {
            blobId: up.json().blobId,
            name: "a/b\\c.txt",
            type: "text/plain\r\nBcc: x@example.test",
            size: 5,
          },
        ],
      }),
    );
    const file = (
      server.submissions[0]!.email as { attachments: Record<string, string>[] }
    ).attachments[0]!;
    expect(file).toMatchObject({
      name: "c.txt",
      type: "application/octet-stream",
    });
  });
});

describe("reply, reply to all, forward", () => {
  it("fills the recipients, the Re: subject and the sanitized quote of a reply", async () => {
    const { a, get, base } = await setup();
    const res = await get(a, `${base("acc-a")}/messages/a-m1/reply?mode=reply`);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      mode: "reply",
      identityId: "a-id1",
      to: [{ name: "Zoe", email: "zoe@example.test" }],
      cc: [],
      subject: "Re: Quote for A",
      quoteHtml: "<p>Hello <b>A</b></p>",
      quoteAuthor: "Zoe",
      quoteDate: "2026-11-20T10:00:00Z",
      attachments: [],
    });
  });

  it("answers everyone but us on a reply to all, and keeps the attachments on a forward", async () => {
    const { a, get, base } = await setup();
    const all = (
      await get(a, `${base("acc-a")}/messages/a-m1/reply?mode=replyAll`)
    ).json();
    expect(all.to.map((r: { email: string }) => r.email)).toEqual([
      "zoe@example.test",
      "carl@example.test",
    ]);
    expect(all.cc).toEqual([{ email: "dana@example.test" }]);
    const fwd = (
      await get(a, `${base("acc-a")}/messages/a-m1/reply?mode=forward`)
    ).json();
    expect(fwd).toMatchObject({ to: [], subject: "Tr: Quote for A" });
    expect(fwd.attachments).toEqual([
      { blobId: "a-blob1", name: "quote.txt", type: "text/plain", size: 16 },
    ]);
  });

  it("threads the sent reply on the original's message id and flags the original answered", async () => {
    const { a, post, base, server, message } = await setup();
    const res = await post(
      a,
      `${base("acc-a")}/send`,
      message({
        to: [{ email: "zoe@example.test" }],
        subject: "Re: Quote for A",
        reply: { emailId: "a-m1", mode: "reply" },
      }),
    );
    expect(res.statusCode).toBe(200);
    expect(server.submissions[0]!.email).toMatchObject({
      inReplyTo: ["m1@zoe.test"],
      references: ["root@zoe.test", "m1@zoe.test"],
    });
    expect(server.account("acc-a").emails[0]!.keywords).toMatchObject({
      $answered: true,
    });
  });

  it("links a forward by References only and flags the original forwarded", async () => {
    const { a, post, base, server, message } = await setup();
    await post(
      a,
      `${base("acc-a")}/send`,
      message({
        subject: "Tr: Quote",
        reply: { emailId: "a-m1", mode: "forward" },
      }),
    );
    const sent = server.submissions[0]!.email;
    expect(sent).not.toHaveProperty("inReplyTo");
    expect(sent).toMatchObject({
      references: ["root@zoe.test", "m1@zoe.test"],
    });
    expect(server.account("acc-a").emails[0]!.keywords).toMatchObject({
      $forwarded: true,
    });
  });

  it("does not take the threading headers from the browser", async () => {
    const { a, post, base, server, message } = await setup();
    const res = await post(a, `${base("acc-a")}/send`, {
      ...message(),
      inReplyTo: ["forged@evil.test"],
      references: ["forged@evil.test"],
    });
    expect(res.statusCode).toBe(400);
    expect(server.submissions).toEqual([]);
  });

  it.each(["send", "drafts"])(
    "accepts each reply mode on %s and refuses an unknown mode or an extra key with 400",
    async (route) => {
      const { a, post, base, server, message } = await setup();
      const url = `${base("acc-a")}/${route}`;
      for (const mode of ["reply", "replyAll", "forward"]) {
        const ok = await post(
          a,
          url,
          message({ reply: { emailId: "a-m1", mode } }),
        );
        expect(ok.statusCode).toBe(200);
      }
      const sent = server.submissions.length;
      for (const reply of [
        { emailId: "a-m1", mode: "shout" },
        { emailId: "a-m1", mode: "reply", kind: "reply" },
      ]) {
        const bad = await post(a, url, message({ reply }));
        expect(bad.statusCode).toBe(400);
      }
      expect(server.submissions.length).toBe(sent);
    },
  );

  it("answers 404 for a message of another mailbox", async () => {
    const { a, get, base } = await setup();
    const res = await get(a, `${base("acc-a")}/messages/b-m1/reply?mode=reply`);
    expect(res.statusCode).toBe(404);
  });
});

describe("signature", () => {
  it("adds the signature of the identity once, even when a draft is saved, reopened and sent", async () => {
    const { a, post, get, base, server, message } = await setup();
    const saved = await post(
      a,
      `${base("acc-a")}/drafts`,
      message({ identityId: "a-id2", html: "<p>Hi</p>" }),
    );
    const reopened = (
      await get(a, `${base("acc-a")}/drafts/${saved.json().id}`)
    ).json();
    expect(reopened.html.match(/crm-signature/g)).toHaveLength(1);
    const sent = await post(
      a,
      `${base("acc-a")}/send`,
      message({
        identityId: "a-id2",
        html: reopened.html,
        draftId: saved.json().id,
      }),
    );
    expect(sent.statusCode).toBe(200);
    const html = (
      server.submissions[0]!.email as {
        bodyValues: Record<string, { value: string }>;
      }
    ).bodyValues.html!.value;
    expect(html.match(/crm-signature/g)).toHaveLength(1);
    expect(html).toContain("The sales team");
  });
});

describe("drafts", () => {
  it("survives a reload: the draft is read back from the mailbox with everything the composer needs", async () => {
    const { a, post, get, base, message, server } = await setup();
    const saved = await post(
      a,
      `${base("acc-a")}/drafts`,
      message({
        to: [{ email: "b@example.test", name: "Bea" }],
        cc: [{ email: "carl@example.test" }],
        subject: "Work in progress",
        html: "<p>Half a thought</p>",
        reply: { emailId: "a-m1", mode: "reply" },
      }),
    );
    expect(saved.statusCode).toBe(200);
    expect(server.submissions).toEqual([]);
    const draft = (
      await get(a, `${base("acc-a")}/drafts/${saved.json().id}`)
    ).json();
    expect(draft).toMatchObject({
      id: saved.json().id,
      identityId: "a-id1",
      to: [{ name: "Bea", email: "b@example.test" }],
      cc: [{ email: "carl@example.test" }],
      subject: "Work in progress",
      html: "<p>Half a thought</p>",
    });
    expect(
      server
        .account("acc-a")
        .emails.filter(
          (e) =>
            e.mailboxIds["a-drafts"] &&
            (e.keywords as Record<string, boolean>).$draft,
        ),
    ).toHaveLength(1);
  });

  it("replaces the previous version: saving again leaves one draft", async () => {
    const { a, post, base, message, server } = await setup();
    const first = await post(a, `${base("acc-a")}/drafts`, message());
    const second = await post(
      a,
      `${base("acc-a")}/drafts`,
      message({ subject: "v2", draftId: first.json().id }),
    );
    expect(second.statusCode).toBe(200);
    const drafts = server
      .account("acc-a")
      .emails.filter((e) => e.mailboxIds["a-drafts"]);
    expect(drafts.map((e) => e.id)).toEqual([second.json().id]);
    expect(drafts[0]!.subject).toBe("v2");
  });

  it("keeps a reopened reply threaded when it is finally sent", async () => {
    const { a, post, base, message, server } = await setup();
    const saved = await post(
      a,
      `${base("acc-a")}/drafts`,
      message({ reply: { emailId: "a-m1", mode: "reply" } }),
    );
    await post(
      a,
      `${base("acc-a")}/send`,
      message({ draftId: saved.json().id }),
    );
    expect(server.submissions[0]!.email).toMatchObject({
      inReplyTo: ["m1@zoe.test"],
    });
    expect(
      server.account("acc-a").emails.filter((e) => e.mailboxIds["a-drafts"]),
    ).toEqual([]);
  });

  it("never destroys or reads a message that is not a draft of the account", async () => {
    const { a, post, get, base, message, server } = await setup();
    const inbox = await post(
      a,
      `${base("acc-a")}/drafts`,
      message({ draftId: "a-m1" }),
    );
    expect(inbox.statusCode).toBe(404);
    const foreign = await post(
      a,
      `${base("acc-a")}/send`,
      message({ draftId: "b-m1" }),
    );
    expect(foreign.statusCode).toBe(404);
    expect((await get(a, `${base("acc-a")}/drafts/a-m1`)).statusCode).toBe(404);
    expect(server.account("acc-a").emails.map((e) => e.id)).toContain("a-m1");
    expect(server.account("acc-b").emails.map((e) => e.id)).toContain("b-m1");
    expect(server.submissions).toEqual([]);
  });
});

describe("recipient suggestions", () => {
  function seedContacts(db: Db) {
    const insert = db.prepare(
      "insert into contact_refs (stalwart_id, first_name, last_name, email_jsonb) values (?, ?, ?, ?)",
    );
    insert.run(
      "c1",
      "Marie",
      "Martin",
      JSON.stringify([
        { email: "marie@acme.test" },
        { email: "m.martin@home.test" },
      ]),
    );
    insert.run(
      "c2",
      "Marc",
      "Durand",
      JSON.stringify([{ email: "marc@acme.test" }]),
    );
    insert.run(
      "c3",
      "Paul",
      "Mariotte",
      JSON.stringify([{ email: "paul@other.test" }]),
    );
    insert.run("c4", "No", "Mail", null);
    insert.run(
      "c5",
      "Bad",
      "Address",
      JSON.stringify([{ email: "not valid" }]),
    );
    for (let i = 0; i < 15; i++) {
      insert.run(
        `bulk${i}`,
        "Bulk",
        `Person${i}`,
        JSON.stringify([{ email: `bulk${i}@bulk.test` }]),
      );
    }
  }

  it("proposes contacts from three letters, by name or by address", async () => {
    const { a, db, get, base } = await setup();
    seedContacts(db);
    const byName = await get(a, `${base("acc-a")}/recipients?q=mar`);
    expect(byName.statusCode).toBe(200);
    expect(byName.json().map((s: { email: string }) => s.email)).toEqual([
      "marc@acme.test",
      "paul@other.test",
      "marie@acme.test",
      "m.martin@home.test",
    ]);
    const byAddress = await get(a, `${base("acc-a")}/recipients?q=other.te`);
    expect(byAddress.json()).toEqual([
      {
        contactId: expect.any(Number),
        name: "Paul Mariotte",
        email: "paul@other.test",
      },
    ]);
    const twoWords = await get(a, `${base("acc-a")}/recipients?q=marie%20acme`);
    expect(twoWords.json().map((s: { email: string }) => s.email)).toEqual([
      "marie@acme.test",
    ]);
  });

  it("proposes nothing under three letters and treats wildcards as plain characters", async () => {
    const { a, db, get, base } = await setup();
    seedContacts(db);
    expect((await get(a, `${base("acc-a")}/recipients?q=ma`)).statusCode).toBe(
      400,
    );
    expect((await get(a, `${base("acc-a")}/recipients?q=`)).statusCode).toBe(
      400,
    );
    expect(
      (await get(a, `${base("acc-a")}/recipients?q=%25%25%25`)).json(),
    ).toEqual([]);
    expect((await get(a, `${base("acc-a")}/recipients?q=___`)).json()).toEqual(
      [],
    );
  });

  it("limits the list to ten and skips contacts with no valid address", async () => {
    const { a, db, get, base } = await setup();
    seedContacts(db);
    const bulk = (await get(a, `${base("acc-a")}/recipients?q=bulk`)).json();
    expect(bulk).toHaveLength(10);
    const bad = await get(a, `${base("acc-a")}/recipients?q=address`);
    expect(bad.json()).toEqual([]);
  });
});

describe("what leaves the CRM", () => {
  it("never puts the administration key in an answer, and sends it only to Stalwart", async () => {
    const { app, a, post, get, base, server, message } = await setup();
    const answers = [
      await get(a, `${base("acc-a")}/identities`),
      await post(a, `${base("acc-a")}/drafts`, message()),
      await post(a, `${base("acc-a")}/send`, message()),
      await app.inject({
        method: "POST",
        url: `${base("acc-a")}/blobs`,
        headers: { ...a, "content-type": "text/plain" },
        payload: "hi",
      }),
    ];
    for (const res of answers) {
      expect([200, 201]).toContain(res.statusCode);
      expect(JSON.stringify([res.body, res.headers])).not.toContain(server.key);
    }
    expect(server.authFailures).toBe(0);
  });
});

describe("Stalwart refusals and the contract", () => {
  it("stops after a 401 on an upload or a send, without a retry and without a second call", async () => {
    const { app, a, post, base, server, message } = await setup();
    server.fail(401);
    const up = await app.inject({
      method: "POST",
      url: `${base("acc-a")}/blobs`,
      headers: { ...a, "content-type": "text/plain" },
      payload: "hello",
    });
    expect(up.statusCode).toBe(503);
    expect(server.requests).toHaveLength(1);
    const send = await post(a, `${base("acc-a")}/send`, message());
    expect(send.statusCode).toBe(503);
    expect(server.requests).toHaveLength(1);
  });

  it("describes every composer route in OpenAPI", async () => {
    const { app, a } = await setup();
    const paths = (
      await app.inject({ url: "/openapi.json", headers: a })
    ).json().paths;
    const root = "/api/mail/accounts/{accountId}";
    expect(paths[`${root}/identities`].get).toBeDefined();
    expect(paths[`${root}/recipients`].get).toBeDefined();
    expect(paths[`${root}/messages/{emailId}/reply`].get).toBeDefined();
    expect(paths[`${root}/drafts`].post).toBeDefined();
    expect(paths[`${root}/drafts/{emailId}`].get).toBeDefined();
    expect(paths[`${root}/send`].post).toBeDefined();
    expect(paths[`${root}/blobs`].post).toBeDefined();
  });
});
