import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { authorizeMailIndexer } from "../src/auth/guard.ts";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import { rebuildAddresses } from "../src/contacts/addresses.ts";
import type { Db } from "../src/db/open.ts";
import { createIndexWriter } from "../src/mail/index/indexWriter.ts";
import { mailScope, type MailRow } from "../src/mail/index/mailScope.ts";
import { makeBareApp } from "./helpers.ts";

let current: { app: FastifyInstance; db: Db } | undefined;
afterEach(async () => {
  await current?.app.close();
  current?.db.close();
  current = undefined;
});

async function setup() {
  const { app, db } = await makeBareApp(
    {},
    { requestsPerMinute: 100_000, authFailuresPerMinute: 100_000 },
  );
  current = { app, db };
  const user = (n: string) => {
    const email = `${n}@example.test`;
    const id = Number(
      db
        .prepare(
          "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, 'user', 0)",
        )
        .run(`acc-${n}`, email).lastInsertRowid,
    );
    const token = app.sessions.create({ subject: `acc-${n}`, email });
    return {
      id,
      email,
      headers: {
        cookie: `${SESSION_COOKIE}=${token}`,
        "sec-fetch-site": "same-origin",
      } as Record<string, string>,
    };
  };
  const a = user("a");
  const b = user("b");
  let n = 0;
  const contact = (first: string, last: string, ...emails: string[]) => {
    n += 1;
    const json = JSON.stringify(emails.map((email) => ({ email })));
    const id = Number(
      db
        .prepare(
          "insert into contact_refs (stalwart_id, first_name, last_name, email_jsonb) values (?, ?, ?, ?)",
        )
        .run(`s${n}`, first, last, json).lastInsertRowid,
    );
    rebuildAddresses(db, id, json);
    return id;
  };
  await app.ready();
  const get = (who: { headers: Record<string, string> }, url: string) =>
    app.inject({ method: "GET", url, headers: who.headers });
  return { app, db, a, b, contact, get };
}

const ME = "me@example.test";
const PAT = "pat@example.test";
const PAT2 = "pat.martin@work.test";
const SAM = "sam@example.test";
const STRANGER = "stranger@nowhere.test";

const inbound = (
  id: string,
  at: number,
  from: string,
  extra: Partial<MailRow> = {},
): MailRow => ({
  emailId: id,
  threadId: `t-${id}`,
  receivedAt: at,
  direction: "in",
  mailboxRole: "inbox",
  subject: `subject ${id}`,
  hasAttachment: false,
  senderVerified: true,
  parties: [
    { role: "from", address: from },
    { role: "to", address: ME },
  ],
  ...extra,
});

const outbound = (
  id: string,
  at: number,
  to: string,
  extra: Partial<MailRow> = {},
): MailRow => ({
  ...inbound(id, at, ME),
  direction: "out",
  mailboxRole: "sent",
  parties: [
    { role: "from", address: ME },
    { role: "to", address: to },
  ],
  ...extra,
});

type Conv = {
  key: string;
  contactId: number | null;
  address: string | null;
  displayName: string;
  lastAt: number;
  lastSubject: string;
  lastDirection: "in" | "out";
  unreadCount: number;
  ambiguous: boolean;
};
type Msg = {
  id: string;
  ts: number;
  direction: "in" | "out";
  subject: string;
  unread: boolean;
} & Record<string, unknown>;
const list = (res: { json: () => unknown }) =>
  res.json() as { items: Conv[]; nextCursor: string | null };
const thread = (res: { json: () => unknown }) =>
  res.json() as { items: Msg[]; nextCursor: string | null };
const addressKey = (address: string) =>
  `a-${Buffer.from(address).toString("base64url")}`;

describe("conversation list", () => {
  it("returns one row per contact with its addresses merged and one row per unknown address", async () => {
    // Arrange
    const { db, a, contact, get } = await setup();
    const pat = contact("Pat", "Martin", PAT, PAT2);
    mailScope(db).upsertMessages(a.id, [
      inbound("m1", 1000, PAT),
      inbound("m2", 2000, PAT2),
      outbound("m3", 3000, PAT),
      inbound("m4", 2500, STRANGER),
    ]);

    // Act
    const res = await get(a, "/api/mail/conversations");

    // Assert
    expect(res.statusCode).toBe(200);
    const body = list(res);
    expect(body.items).toEqual([
      {
        key: `c-${pat}`,
        contactId: pat,
        address: null,
        displayName: "Pat Martin",
        lastAt: 3000,
        lastSubject: "subject m3",
        lastDirection: "out",
        unreadCount: 0,
        pinned: false,
        snoozedUntil: null,
        ambiguous: false,
      },
      {
        key: addressKey(STRANGER),
        contactId: null,
        address: STRANGER,
        displayName: STRANGER,
        lastAt: 2500,
        lastSubject: "subject m4",
        lastDirection: "in",
        unreadCount: 0,
        pinned: false,
        snoozedUntil: null,
        ambiguous: false,
      },
    ]);
    expect(body.nextCursor).toBeNull();
    expect(JSON.stringify(body)).not.toMatch(
      /"(body|preview|html|text_body|snippet)"/,
    );
  });

  it("makes no conversation of the user's own address or of the other recipients of an inbound mail", async () => {
    const { db, a, get } = await setup();
    mailScope(db).upsertMessages(a.id, [
      inbound("m1", 1000, PAT, {
        parties: [
          { role: "from", address: PAT },
          { role: "to", address: a.email },
          { role: "cc", address: SAM },
        ],
      }),
    ]);

    const body = list(await get(a, "/api/mail/conversations"));

    expect(body.items.map((c) => c.address)).toEqual([PAT]);
  });

  it("counts unread messages per conversation and filters on unread", async () => {
    const { db, a, contact, get } = await setup();
    const pat = contact("Pat", "Martin", PAT, PAT2);
    const writer = createIndexWriter(db, authorizeMailIndexer());
    writer.upsert(a.id, [
      {
        emailId: "u1",
        receivedAt: 100,
        direction: "in",
        subject: "one",
        from: [PAT],
        to: [ME],
        unread: true,
      },
      {
        emailId: "u2",
        receivedAt: 200,
        direction: "in",
        subject: "two",
        from: [PAT2],
        to: [ME],
        unread: true,
      },
      {
        emailId: "u3",
        receivedAt: 300,
        direction: "in",
        subject: "three",
        from: [STRANGER],
        to: [ME],
      },
    ]);

    const all = list(await get(a, "/api/mail/conversations"));
    const unread = list(await get(a, "/api/mail/conversations?unread=true"));

    expect(all.items.map((c) => [c.key, c.unreadCount])).toEqual([
      [addressKey(STRANGER), 0],
      [`c-${pat}`, 2],
    ]);
    expect(unread.items.map((c) => [c.key, c.unreadCount])).toEqual([
      [`c-${pat}`, 2],
    ]);
  });

  it("reports an unread count of 0 for rows written without the flag", async () => {
    const { db, a, get } = await setup();
    mailScope(db).upsertMessages(a.id, [inbound("m1", 1000, PAT)]);

    const body = list(await get(a, "/api/mail/conversations?unread=false"));

    expect(body.items.map((c) => c.unreadCount)).toEqual([0]);
  });

  it("filters on q by contact name, address and last subject, ignoring case", async () => {
    const { db, a, contact, get } = await setup();
    contact("Pat", "Martin", PAT);
    contact("Sam", "Durand", SAM);
    mailScope(db).upsertMessages(a.id, [
      inbound("m1", 1000, PAT, { subject: "Quarterly INVOICE" }),
      inbound("m2", 2000, SAM, { subject: "Lunch" }),
    ]);
    const names = async (q: string) =>
      list(
        await get(a, `/api/mail/conversations?q=${encodeURIComponent(q)}`),
      ).items.map((c) => c.displayName);

    expect(await names("MARTIN")).toEqual(["Pat Martin"]);
    expect(await names("sam@example")).toEqual(["Sam Durand"]);
    expect(await names("invoice")).toEqual(["Pat Martin"]);
    expect(await names("nobody")).toEqual([]);
  });

  it("returns the oldest contact for an address two contacts hold, flagged ambiguous", async () => {
    const { db, a, contact, get } = await setup();
    const oldest = contact("Old", "One", PAT);
    contact("New", "Two", PAT);
    mailScope(db).upsertMessages(a.id, [inbound("m1", 1000, PAT)]);

    const body = list(await get(a, "/api/mail/conversations"));

    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({
      contactId: oldest,
      displayName: "Old One",
      ambiguous: true,
    });
  });

  it("pages with an opaque cursor and returns every row once, newest first", async () => {
    const { db, a, get } = await setup();
    const times = [50, 40, 40, 20, 10];
    mailScope(db).upsertMessages(
      a.id,
      times.map((t, i) => inbound(`m${i}`, t, `x${i}@other.test`)),
    );
    const full = list(await get(a, "/api/mail/conversations")).items;
    expect(full.map((c) => c.lastAt)).toEqual(times);

    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const url: string = `/api/mail/conversations?limit=2${cursor ? `&cursor=${cursor}` : ""}`;
      const body = list(await get(a, url));
      seen.push(...body.items.map((c) => c.key));
      cursor = body.nextCursor;
      pages += 1;
    } while (cursor !== null);

    expect(pages).toBe(3);
    expect(seen).toEqual(full.map((c) => c.key));
  });

  it("answers 400 to a forged cursor and 401 without a session", async () => {
    const { app, a, get } = await setup();

    expect(
      (await get(a, "/api/mail/conversations?cursor=AAAA")).statusCode,
    ).toBe(400);
    expect(
      (await app.inject({ method: "GET", url: "/api/mail/conversations" }))
        .statusCode,
    ).toBe(401);
  });
});

describe("conversation messages", () => {
  it("pages the messages of a contact across its addresses, counterpart only", async () => {
    const { db, a, contact, get } = await setup();
    const pat = contact("Pat", "Martin", PAT, PAT2);
    mailScope(db).upsertMessages(a.id, [
      inbound("m1", 100, PAT),
      inbound("m2", 200, PAT2, { hasAttachment: true }),
      outbound("m3", 300, PAT),
      // Pat is only copied on a mail from someone else: not Pat's conversation.
      inbound("m5", 250, STRANGER, {
        parties: [
          { role: "from", address: STRANGER },
          { role: "to", address: ME },
          { role: "cc", address: PAT },
        ],
      }),
    ]);

    const first = thread(
      await get(a, `/api/mail/conversations/c-${pat}/messages?limit=2`),
    );
    expect(first.items.map((m) => m.id)).toEqual(["m3", "m2"]);
    expect(first.items[0]).toMatchObject({
      ts: 300,
      direction: "out",
      subject: "subject m3",
      unread: false,
    });
    expect(first.items[1]).toMatchObject({ hasAttachment: true });
    expect(first.nextCursor).not.toBeNull();

    const second = thread(
      await get(
        a,
        `/api/mail/conversations/c-${pat}/messages?limit=2&cursor=${first.nextCursor}`,
      ),
    );
    expect(second.items.map((m) => m.id)).toEqual(["m1"]);
    expect(second.nextCursor).toBeNull();
    expect(JSON.stringify(first)).not.toMatch(
      /"(body|preview|html|text_body|snippet)"/,
    );
  });

  it("counts only incoming unread messages and reports outgoing ones as read", async () => {
    // Arrange
    const { db, a, get } = await setup();
    mailScope(db).upsertMessages(a.id, [
      inbound("m1", 100, STRANGER, { unread: true }),
      outbound("m2", 200, STRANGER, { unread: true }),
    ]);

    // Act
    const body = list(await get(a, "/api/mail/conversations"));
    const messages = thread(
      await get(a, `/api/mail/conversations/${addressKey(STRANGER)}/messages`),
    );

    // Assert
    expect(body.items.map((c) => [c.key, c.unreadCount])).toEqual([
      [addressKey(STRANGER), 1],
    ]);
    expect(messages.items.map((m) => [m.id, m.unread])).toEqual([
      ["m2", false],
      ["m1", true],
    ]);
  });

  it("serves the messages of an unknown address and reports their unread flag", async () => {
    const { db, a, get } = await setup();
    const writer = createIndexWriter(db, authorizeMailIndexer());
    writer.upsert(a.id, [
      {
        emailId: "s1",
        receivedAt: 100,
        direction: "in",
        subject: "hello",
        from: [STRANGER],
        to: [ME],
        unread: true,
      },
      {
        emailId: "s2",
        receivedAt: 200,
        direction: "in",
        subject: "again",
        from: [PAT],
        to: [ME],
      },
    ]);

    const body = thread(
      await get(a, `/api/mail/conversations/${addressKey(STRANGER)}/messages`),
    );

    expect(body.items.map((m) => [m.id, m.unread])).toEqual([["s1", true]]);
  });

  it("answers 404 to a malformed key, an unknown contact and a non-address key, and 400 to a list cursor", async () => {
    const { db, a, contact, get } = await setup();
    const pat = contact("Pat", "Martin", PAT);
    mailScope(db).upsertMessages(a.id, [
      inbound("m1", 100, PAT),
      inbound("m2", 200, SAM),
    ]);
    const listed = list(await get(a, "/api/mail/conversations?limit=1"));

    expect(
      (await get(a, "/api/mail/conversations/zzz/messages")).statusCode,
    ).toBe(404);
    expect(
      (await get(a, "/api/mail/conversations/c-99999/messages")).statusCode,
    ).toBe(404);
    expect(
      (
        await get(
          a,
          `/api/mail/conversations/a-${Buffer.from("not-an-address").toString("base64url")}/messages`,
        )
      ).statusCode,
    ).toBe(404);
    expect(listed.nextCursor).not.toBeNull();
    expect(
      (
        await get(
          a,
          `/api/mail/conversations/c-${pat}/messages?cursor=${listed.nextCursor}`,
        )
      ).statusCode,
    ).toBe(400);
  });
});

describe("conversation isolation (D-H3)", () => {
  it("gives user B only B's rows, subjects and counts for a contact both wrote to", async () => {
    const { db, a, b, contact, get } = await setup();
    const pat = contact("Pat", "Martin", PAT);
    const writer = createIndexWriter(db, authorizeMailIndexer());
    writer.upsert(a.id, [
      {
        emailId: "m1",
        receivedAt: 1000,
        direction: "in",
        subject: "secret plan",
        from: [PAT],
        to: [ME],
        unread: true,
      },
      {
        emailId: "m2",
        receivedAt: 2000,
        direction: "in",
        subject: "more secrets",
        from: [PAT],
        to: [ME],
        unread: true,
      },
    ]);
    writer.upsert(b.id, [
      {
        emailId: "m1",
        receivedAt: 1500,
        direction: "in",
        subject: "b only",
        from: [PAT],
        to: [ME],
      },
    ]);

    const asA = list(await get(a, "/api/mail/conversations"));
    const asB = list(await get(b, "/api/mail/conversations"));
    const threadB = thread(
      await get(b, `/api/mail/conversations/c-${pat}/messages`),
    );

    expect(asA.items[0]).toMatchObject({ lastAt: 2000, unreadCount: 2 });
    expect(asB.items).toHaveLength(1);
    expect(asB.items[0]).toMatchObject({
      lastAt: 1500,
      lastSubject: "b only",
      unreadCount: 0,
    });
    expect(threadB.items.map((m) => m.subject)).toEqual(["b only"]);
    expect(JSON.stringify([asB, threadB])).not.toContain("secret");
  });

  it("gives user B an empty list and empty threads when only A has mail", async () => {
    const { db, a, b, contact, get } = await setup();
    const pat = contact("Pat", "Martin", PAT);
    mailScope(db).upsertMessages(a.id, [
      inbound("m1", 1000, PAT),
      inbound("m2", 2000, STRANGER),
    ]);

    expect(list(await get(b, "/api/mail/conversations")).items).toEqual([]);
    expect(
      thread(await get(b, `/api/mail/conversations/c-${pat}/messages`)).items,
    ).toEqual([]);
    expect(
      thread(
        await get(
          b,
          `/api/mail/conversations/${addressKey(STRANGER)}/messages`,
        ),
      ).items,
    ).toEqual([]);
  });
});

describe("conversation list performance", () => {
  it("serves 50 rows in under 200 ms (p95) on 10 000 mails", async () => {
    const { db, a, contact, get } = await setup();
    const firstContact = contact("C0", "X", "p0@other.test");
    for (let i = 1; i < 100; i++) contact(`C${i}`, "X", `p${i}@other.test`);
    const rows: MailRow[] = [];
    for (let i = 0; i < 10_000; i++) {
      rows.push(inbound(`m${i}`, 1_000_000 + i, `p${i % 400}@other.test`));
    }
    mailScope(db).upsertMessages(a.id, rows);
    const targets = [
      "/api/mail/conversations?limit=50",
      `/api/mail/conversations/c-${firstContact}/messages?limit=50`,
    ];
    for (const url of targets) {
      const times: number[] = [];
      for (let i = 0; i < 40; i++) {
        const t0 = performance.now();
        const res = await get(a, url);
        times.push(performance.now() - t0);
        expect(res.statusCode).toBe(200);
      }
      times.sort((x, y) => x - y);
      const p95 = times[Math.floor(times.length * 0.95) - 1]!;
      expect(p95).toBeLessThan(200);
    }
  }, 60_000);
});
