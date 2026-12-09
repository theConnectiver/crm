import { afterEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import { rebuildAddresses } from "../src/contacts/addresses.ts";
import type { Db } from "../src/db/open.ts";
import { presetTime } from "../src/hub/conversationPrefs.ts";
import { mailScope, type MailRow } from "../src/mail/index/mailScope.ts";
import { makeBareApp } from "./helpers.ts";

let current: { app: FastifyInstance; db: Db } | undefined;
afterEach(async () => {
  await current?.app.close();
  current?.db.close();
  current = undefined;
});

const ME = "me@example.test";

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
  const contact = (first: string, email: string) => {
    n += 1;
    const json = JSON.stringify([{ email }]);
    const id = Number(
      db
        .prepare(
          "insert into contact_refs (stalwart_id, first_name, last_name, email_jsonb) values (?, ?, 'Test', ?)",
        )
        .run(`s${n}`, first, json).lastInsertRowid,
    );
    rebuildAddresses(db, id, json);
    return `c-${id}`;
  };
  const mail = (userId: number, id: string, at: number, from: string) => {
    const row: MailRow = {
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
    };
    mailScope(db).upsertMessages(userId, [row]);
  };
  await app.ready();
  const call = (
    who: { headers: Record<string, string> },
    method: "GET" | "PUT" | "DELETE",
    url: string,
    payload?: unknown,
  ) => app.inject({ method, url, headers: who.headers, payload } as never);
  const keys = async (who: { headers: Record<string, string> }, q = "") =>
    (
      (await call(who, "GET", `/api/mail/conversations${q}`)).json() as {
        items: { key: string; pinned: boolean; snoozedUntil: number | null }[];
      }
    ).items.map((c) => c.key);
  return { app, db, a, b, contact, mail, call, keys };
}

describe("snooze presets in Europe/Paris", () => {
  it("counts tomorrow 09:00 in Paris time across the spring DST change", () => {
    // Saturday 2026-03-28 12:00 UTC; Paris goes to summer time that night.
    const now = Date.UTC(2026, 2, 28, 12);

    expect(new Date(presetTime("tomorrow", now)).toISOString()).toBe(
      "2026-03-29T07:00:00.000Z",
    );
  });

  it("picks the next Monday 09:00 and the next Saturday 09:00 in winter", () => {
    // Wednesday 2026-12-09 10:00 UTC.
    const now = Date.UTC(2026, 11, 9, 10);

    expect(new Date(presetTime("next_week", now)).toISOString()).toBe(
      "2026-12-14T08:00:00.000Z",
    );
    expect(new Date(presetTime("weekend", now)).toISOString()).toBe(
      "2026-12-12T08:00:00.000Z",
    );
  });

  it("falls to tomorrow morning when 18:00 is less than an hour away", () => {
    const now = Date.UTC(2026, 11, 9, 16, 30); // 17:30 in Paris

    expect(new Date(presetTime("later_today", now)).toISOString()).toBe(
      "2026-12-10T08:00:00.000Z",
    );
  });
});

describe("snooze", () => {
  it("hides a snoozed conversation, lists it on the snoozed view and returns it when the time passes", async () => {
    const { db, a, contact, mail, call, keys } = await setup();
    const pat = contact("Pat", "pat@example.test");
    const sam = contact("Sam", "sam@example.test");
    mail(a.id, "m1", 1000, "pat@example.test");
    mail(a.id, "m2", 2000, "sam@example.test");

    const res = await call(a, "PUT", `/api/mail/conversations/${pat}/snooze`, {
      preset: "tomorrow",
    });

    expect(res.statusCode).toBe(200);
    expect(await keys(a)).toEqual([sam]);
    expect(await keys(a, "?snoozed=true")).toEqual([pat]);
    // The time passes: the row is back with no job having run.
    db.prepare("update conversation_prefs set snoozed_until = 1").run();
    expect(await keys(a)).toEqual([sam, pat]);
    expect(await keys(a, "?snoozed=true")).toEqual([]);
  });

  it("accepts a custom date and refuses a past or far-future one", async () => {
    const { a, contact, call, keys } = await setup();
    const pat = contact("Pat", "pat@example.test");
    const url = `/api/mail/conversations/${pat}/snooze`;

    const ok = await call(a, "PUT", url, { until: Date.now() + 86_400_000 });
    const past = await call(a, "PUT", url, { until: Date.now() - 1000 });
    const far = await call(a, "PUT", url, {
      until: Date.now() + 5 * 366 * 86_400_000,
    });

    expect(ok.statusCode).toBe(200);
    expect([past.statusCode, far.statusCode]).toEqual([400, 400]);
    expect(await keys(a, "?snoozed=true")).toEqual([]);
  });

  it("wakes a conversation on demand", async () => {
    const { a, contact, mail, call, keys } = await setup();
    const pat = contact("Pat", "pat@example.test");
    mail(a.id, "m1", 1000, "pat@example.test");
    await call(a, "PUT", `/api/mail/conversations/${pat}/snooze`, {
      preset: "next_week",
    });

    await call(a, "DELETE", `/api/mail/conversations/${pat}/snooze`);

    expect(await keys(a)).toEqual([pat]);
  });

  it("is per user: B still sees what A snoozed, and cannot be affected by A", async () => {
    const { a, b, contact, mail, call, keys } = await setup();
    const pat = contact("Pat", "pat@example.test");
    mail(a.id, "m1", 1000, "pat@example.test");
    mail(b.id, "m2", 1000, "pat@example.test");

    await call(a, "PUT", `/api/mail/conversations/${pat}/snooze`, {
      preset: "tomorrow",
    });
    await call(a, "PUT", `/api/mail/conversations/${pat}/pin`);

    expect(await keys(a)).toEqual([]);
    expect(await keys(b)).toEqual([pat]);
    const rowB = (
      (await call(b, "GET", "/api/mail/conversations")).json() as {
        items: { pinned: boolean }[];
      }
    ).items[0]!;
    expect(rowB.pinned).toBe(false);
  });

  it("answers 404 for a key that is not a conversation key", async () => {
    const { a, call } = await setup();

    const res = await call(a, "PUT", "/api/mail/conversations/nope/snooze", {
      preset: "tomorrow",
    });

    expect(res.statusCode).toBe(404);
  });
});

describe("pin", () => {
  it("keeps pinned conversations on top, across pages, until unpinned", async () => {
    const { a, contact, mail, call, keys } = await setup();
    const old = contact("Old", "old@example.test");
    const mid = contact("Mid", "mid@example.test");
    const fresh = contact("Fresh", "fresh@example.test");
    mail(a.id, "m1", 1000, "old@example.test");
    mail(a.id, "m2", 2000, "mid@example.test");
    mail(a.id, "m3", 3000, "fresh@example.test");

    await call(a, "PUT", `/api/mail/conversations/${old}/pin`);

    expect(await keys(a)).toEqual([old, fresh, mid]);
    const first = (
      await call(a, "GET", "/api/mail/conversations?limit=2")
    ).json() as { items: { key: string }[]; nextCursor: string };
    const second = (
      await call(
        a,
        "GET",
        `/api/mail/conversations?limit=2&cursor=${first.nextCursor}`,
      )
    ).json() as { items: { key: string }[]; nextCursor: string | null };
    expect([...first.items, ...second.items].map((c) => c.key)).toEqual([
      old,
      fresh,
      mid,
    ]);
    await call(a, "DELETE", `/api/mail/conversations/${old}/pin`);
    expect(await keys(a)).toEqual([fresh, mid, old]);
  });
});

describe("OAuth access", () => {
  it("lets mail:send pin and snooze, refuses mail:read for writes and a token without mail scope", async () => {
    const { app, db, a, contact, mail } = await setup();
    const pat = contact("Pat", "pat@example.test");
    mail(a.id, "m1", 1000, "pat@example.test");
    const mint = (scopes: string[]) => {
      const clientId = app.oauth.registerClient({
        clientName: "scope",
        redirectUris: ["https://client.example/cb"],
      })!.clientId;
      const verifier = "v".repeat(50);
      const code = app.oauth.createGrantWithCode({
        userId: a.id,
        clientId,
        scopes: scopes as never,
        resource: null,
        codeChallenge: createHash("sha256")
          .update(verifier)
          .digest("base64url"),
        redirectUri: "https://client.example/cb",
        actor: "test",
      });
      const set = app.oauth.exchangeCode({
        code,
        clientId,
        redirectUri: "https://client.example/cb",
        codeVerifier: verifier,
      });
      if (typeof set === "string") throw new Error(set);
      return { authorization: `Bearer ${set.accessToken}` };
    };
    const send = (
      h: Record<string, string>,
      method: "GET" | "PUT",
      url: string,
    ) =>
      app.inject({
        method,
        url,
        headers: h,
      } as never);
    const pinUrl = `/api/mail/conversations/${pat}/pin`;

    const writer = mint(["mail:send"]);
    const reader = mint(["mail:read"]);
    const other = mint(["contacts:read"]);

    expect((await send(writer, "PUT", pinUrl)).statusCode).toBe(200);
    expect(
      (await send(reader, "GET", "/api/mail/conversations")).statusCode,
    ).toBe(200);
    expect((await send(reader, "PUT", pinUrl)).statusCode).toBe(403);
    expect(
      (await send(other, "GET", "/api/mail/conversations")).statusCode,
    ).toBe(403);
    expect(
      db.prepare("select count(*) as n from conversation_prefs").get(),
    ).toEqual({ n: 1 });
  });
});
