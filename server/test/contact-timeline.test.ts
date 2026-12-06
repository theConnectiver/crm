import { createHash } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import { writeAudit } from "../src/audit.ts";
import { eventScope } from "../src/calendar/eventIndex.ts";
import { KINDS } from "../src/hub/timeline.ts";
import { rebuildAddresses } from "../src/contacts/addresses.ts";
import type { Db } from "../src/db/open.ts";
import { mailScope, type MailRow } from "../src/mail/index/mailScope.ts";
import { createLink } from "../src/mail/links/links.ts";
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
  const contact = (...emails: string[]) => {
    n += 1;
    const json = JSON.stringify(emails.map((email) => ({ email })));
    const id = Number(
      db
        .prepare(
          "insert into contact_refs (stalwart_id, first_name, email_jsonb) values (?, 'C', ?)",
        )
        .run(`s${n}`, json).lastInsertRowid,
    );
    rebuildAddresses(db, id, json);
    return id;
  };
  await app.ready();
  const get = (who: { headers: Record<string, string> }, url: string) =>
    app.inject({ method: "GET", url, headers: who.headers });
  return { app, db, a, b, contact, get };
}

const mail = (
  id: string,
  at: number,
  addresses: string[],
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
  parties: addresses.map((address, i) => ({
    role: i === 0 ? ("from" as const) : ("to" as const),
    address,
  })),
  ...extra,
});

const PAT = "pat@example.test";
const SAM = "sam@example.test";

type Item = { kind: string; id: string; ts: number } & Record<string, unknown>;
const page = (res: { json: () => unknown }) =>
  res.json() as { items: Item[]; nextCursor: string | null };

describe("contact timeline", () => {
  it("returns all eight kinds, newest first, with no body field", async () => {
    const { db, a, contact, get } = await setup();
    const c = contact(PAT);
    mailScope(db).upsertMessages(a.id, [
      mail("m1", 6000, [PAT]),
      mail("inv1", 5500, [PAT]),
      mail("det1", 5200, [PAT]),
    ]);
    db.prepare(
      "insert into intake_log (user_id, kind, message_id, uid, action) values (?, 'invitation', 'inv1', 'u1', 'inserted')",
    ).run(a.id);
    db.prepare(
      "insert into intake_log (user_id, kind, message_id, action, reason, start_at) values (?, 'suggestion', 'det1', 'suggested', 'hedged', 9000000)",
    ).run(a.id);
    eventScope(db).upsertEvents(a.id, [
      {
        uid: "ev1",
        jmapId: "j1",
        start: 5000,
        end: 5500,
        title: "Lunch",
        organizer: a.email,
        attendees: [PAT],
      },
    ]);
    db.prepare(
      "insert into contact_notes (contact_id, text, date, owner_id) values (?, 'hello', '1970-01-01T00:00:04.000Z', ?)",
    ).run(c, a.id);
    const task = Number(
      db
        .prepare(
          "insert into tasks (contact_id, text, created_at, owner_id) values (?, 'call', '1970-01-01T00:00:03.000Z', ?)",
        )
        .run(c, a.id).lastInsertRowid,
    );
    const deal = Number(
      db
        .prepare(
          "insert into deals (name, stage, contact_ids, created_at) values ('Big', 'lead', ?, '1970-01-01T00:00:02.000Z')",
        )
        .run(JSON.stringify([c])).lastInsertRowid,
    );
    createLink(db, a.id, a.email, {
      accountId: "acc-a",
      messageId: "m1",
      entityType: "task",
      entityId: task,
    });
    db.prepare(
      "update mail_links set created_at = '1970-01-01T00:00:01.000Z'",
    ).run();

    const res = await get(a, `/api/contacts/${c}/timeline`);
    expect(res.statusCode).toBe(200);
    const body = page(res);
    const kinds = new Set(body.items.map((i) => i.kind));
    expect([...kinds].sort()).toEqual([...KINDS].sort());
    const stamps = body.items.map((i) => i.ts);
    expect(stamps).toEqual([...stamps].sort((x, y) => y - x));
    expect(body.nextCursor).toBeNull();
    expect(body.items[0]).toMatchObject({ subject: "subject m1", id: "m1" });
    expect(body.items.find((i) => i.kind === "link")).toMatchObject({
      entityType: "task",
      entityId: task,
    });
    expect(JSON.stringify(body)).not.toMatch(/"(body|preview|html|text_body)"/);
    expect(deal).toBeGreaterThan(0);
  });

  it("gives user B zero mail rows and no mail link of A when only A exchanged mail", async () => {
    const { db, a, b, contact, get } = await setup();
    const c = contact(PAT);
    mailScope(db).upsertMessages(a.id, [
      mail("m1", 1000, [PAT]),
      mail("m2", 2000, [PAT]),
    ]);
    createLink(db, a.id, a.email, {
      accountId: "acc-a",
      messageId: "m1",
      entityType: "contact",
      entityId: c,
    });
    const asA = page(await get(a, `/api/contacts/${c}/timeline`));
    const asB = page(await get(b, `/api/contacts/${c}/timeline`));
    expect(asA.items.map((i) => i.kind)).toEqual(["link", "mail", "mail"]);
    expect(asB.items).toEqual([]);
    expect(JSON.stringify(asB)).not.toContain("subject m");
  });

  it("reduces another user's appointment to its dates and owner", async () => {
    const { db, a, b, contact, get } = await setup();
    const c = contact(PAT);
    eventScope(db).upsertEvents(b.id, [
      {
        uid: "secret-uid",
        jmapId: null,
        start: 9000,
        end: 9900,
        title: "Private dentist",
        organizer: b.email,
        attendees: [PAT],
      },
    ]);
    const asA = page(await get(a, `/api/contacts/${c}/timeline`));
    expect(asA.items).toHaveLength(1);
    expect(asA.items[0]).toMatchObject({
      kind: "event",
      ts: 9000,
      end: 9900,
      mine: false,
      title: null,
      ownerEmail: b.email,
    });
    const raw = JSON.stringify(asA);
    expect(raw).not.toContain("Private dentist");
    expect(raw).not.toContain("secret-uid");
    const asB = page(await get(b, `/api/contacts/${c}/timeline`));
    expect(asB.items[0]).toMatchObject({
      mine: true,
      title: "Private dentist",
    });
  });

  it("tells a tentative appointment from a confirmed one for its owner only", async () => {
    const { db, a, b, contact, get } = await setup();
    const c = contact(PAT);
    const row = (
      uid: string,
      start: number,
      status: "tentative" | "confirmed",
    ) => ({
      uid,
      jmapId: null,
      start,
      end: start + 100,
      title: uid,
      organizer: PAT,
      status,
      attendees: [PAT],
    });
    eventScope(db).upsertEvents(a.id, [row("mine-t", 3000, "tentative")]);
    eventScope(db).upsertEvents(a.id, [row("mine-c", 2000, "confirmed")]);
    eventScope(db).upsertEvents(b.id, [row("theirs", 1000, "tentative")]);
    const items = page(await get(a, `/api/contacts/${c}/timeline`)).items;
    expect(items.map((i) => [i.ts, i.status])).toEqual([
      [3000, "tentative"],
      [2000, "confirmed"],
      [1000, null],
    ]);
  });

  it("lists the invitations the intake handled, for the mailbox owner only", async () => {
    const { db, a, b, contact, get } = await setup();
    const c = contact(PAT);
    mailScope(db).upsertMessages(a.id, [
      mail("inv1", 4000, [PAT]),
      mail("inv2", 3000, [PAT]),
      mail("inv3", 2000, [PAT]),
      mail("plain", 1000, [PAT]),
    ]);
    const log = db.prepare(
      "insert into intake_log (user_id, kind, message_id, uid, action) values (?, 'invitation', ?, ?, ?)",
    );
    log.run(a.id, "inv1", "u1", "inserted");
    log.run(a.id, "inv2", "u2", "skipped");
    log.run(a.id, "inv3", "u3", "failed");
    const asA = page(
      await get(a, `/api/contacts/${c}/timeline?kinds=invitation`),
    );
    expect(asA.items).toEqual([
      {
        id: "inv1",
        kind: "invitation",
        ts: 4000,
        action: "inserted",
        eventId: "u1",
      },
      {
        id: "inv2",
        kind: "invitation",
        ts: 3000,
        action: "skipped",
        eventId: "u2",
      },
    ]);
    const asB = page(
      await get(b, `/api/contacts/${c}/timeline?kinds=invitation`),
    );
    expect(asB.items).toEqual([]);
  });

  it("lists the appointments the intake found, for the mailbox owner only, and never a dismissed, skipped or manual one", async () => {
    const { db, a, b, contact, get } = await setup();
    const c = contact(PAT);
    mailScope(db).upsertMessages(a.id, [
      mail("d-auto", 6000, [PAT], { subject: "Point budget" }),
      mail("d-sugg", 5000, [PAT]),
      mail("d-kept", 4000, [PAT]),
      mail("d-manual", 3000, [PAT]),
      mail("d-dismissed", 2000, [PAT]),
      mail("d-nostart", 1000, [PAT]),
    ]);
    const log = db.prepare(
      "insert into intake_log (user_id, kind, message_id, action, reason, start_at) values (?, 'suggestion', ?, ?, ?, ?)",
    );
    const auto = Number(
      log.run(a.id, "d-auto", "inserted", "auto", 9_000_000).lastInsertRowid,
    );
    log.run(a.id, "d-sugg", "suggested", "hedged", 8_000_000);
    log.run(a.id, "d-kept", "inserted", "kept", 7_000_000);
    log.run(a.id, "d-manual", "inserted", null, 6_000_000);
    log.run(a.id, "d-dismissed", "dismissed", null, 5_000_000);
    log.run(a.id, "d-nostart", "skipped", "no_candidate", null);
    // B holds a row for the same message id but has no mail of his own.
    log.run(b.id, "d-auto", "inserted", "auto", 9_000_000);

    const asA = page(
      await get(a, `/api/contacts/${c}/timeline?kinds=detected`),
    );
    expect(asA.items).toEqual([
      {
        id: "d-auto",
        kind: "detected",
        ts: 6000,
        action: "inserted",
        logId: auto,
        subject: "Point budget",
        start: 9_000_000,
      },
      {
        id: "d-sugg",
        kind: "detected",
        ts: 5000,
        action: "suggested",
        logId: null,
        subject: "subject d-sugg",
        start: 8_000_000,
      },
      {
        id: "d-kept",
        kind: "detected",
        ts: 4000,
        action: "inserted",
        logId: null,
        subject: "subject d-kept",
        start: 7_000_000,
      },
    ]);
    const asB = page(
      await get(b, `/api/contacts/${c}/timeline?kinds=detected`),
    );
    expect(asB.items).toEqual([]);
  });

  it("shows the suggestion of an ambiguous sender under both contacts that share the address, and no automatic insertion", async () => {
    const { db, a, contact, get } = await setup();
    const first = contact(PAT);
    const second = contact(PAT);
    mailScope(db).upsertMessages(a.id, [mail("amb", 1000, [PAT])]);
    db.prepare(
      "insert into intake_log (user_id, kind, message_id, action, reason, start_at) values (?, 'suggestion', 'amb', 'suggested', 'ambiguous_contact', 5000)",
    ).run(a.id);

    for (const id of [first, second]) {
      const items = page(
        await get(a, `/api/contacts/${id}/timeline?kinds=detected`),
      ).items;
      expect(items).toEqual([
        expect.objectContaining({
          id: "amb",
          action: "suggested",
          logId: null,
        }),
      ]);
    }
  });

  it("lists a mail once under each known participant's contact", async () => {
    const { db, a, contact, get } = await setup();
    const pat = contact(PAT);
    const sam = contact(SAM);
    mailScope(db).upsertMessages(a.id, [mail("shared", 1000, [PAT, SAM])]);
    const both = [pat, sam];
    for (const id of both) {
      const items = page(await get(a, `/api/contacts/${id}/timeline`)).items;
      expect(items.map((i) => i.id)).toEqual(["shared"]);
    }
  });

  it("returns a mail once even when several of the contact's addresses took part", async () => {
    const { db, a, contact, get } = await setup();
    const c = contact(PAT, "pat2@example.test");
    mailScope(db).upsertMessages(a.id, [
      mail("m1", 1000, [PAT, "pat2@example.test"]),
    ]);
    expect(
      page(await get(a, `/api/contacts/${c}/timeline`)).items,
    ).toHaveLength(1);
  });

  it("filters by kinds and rejects an unknown kind", async () => {
    const { db, a, contact, get } = await setup();
    const c = contact(PAT);
    mailScope(db).upsertMessages(a.id, [mail("m1", 1000, [PAT])]);
    db.prepare("insert into tasks (contact_id, text) values (?, 'x')").run(c);
    const only = page(await get(a, `/api/contacts/${c}/timeline?kinds=task`));
    expect(only.items.map((i) => i.kind)).toEqual(["task"]);
    const two = page(
      await get(a, `/api/contacts/${c}/timeline?kinds=task,mail`),
    );
    expect(new Set(two.items.map((i) => i.kind))).toEqual(
      new Set(["task", "mail"]),
    );
    expect(
      (await get(a, `/api/contacts/${c}/timeline?kinds=bogus`)).statusCode,
    ).toBe(400);
  });

  it("reports deal creation and stage changes from the audit log", async () => {
    const { db, a, contact, get } = await setup();
    const c = contact(PAT);
    const d = Number(
      db
        .prepare(
          "insert into deals (name, stage, contact_ids, created_at) values ('Big', 'lead', ?, '2026-01-01T00:00:00.000Z')",
        )
        .run(JSON.stringify([c])).lastInsertRowid,
    );
    writeAudit(db, {
      actor: a.email,
      action: "update",
      entity: "deals",
      recordId: d,
      before: { stage: "lead" },
      after: { stage: "won" },
    });
    // A non-stage update and another deal's change must not show.
    writeAudit(db, {
      actor: a.email,
      action: "update",
      entity: "deals",
      recordId: d,
      before: { stage: "won", name: "x" },
      after: { stage: "won", name: "y" },
    });
    writeAudit(db, {
      actor: a.email,
      action: "update",
      entity: "deals",
      recordId: d + 100,
      before: { stage: "a" },
      after: { stage: "b" },
    });
    const items = page(
      await get(a, `/api/contacts/${c}/timeline?kinds=deal`),
    ).items;
    expect(
      items.map((i) => [i["change"], i["fromStage"], i["toStage"]]),
    ).toEqual([
      ["stage", "lead", "won"],
      ["created", null, "lead"],
    ]);
  });

  it("shows mail links only to their owner", async () => {
    const { db, a, b, contact, get } = await setup();
    const c = contact(PAT);
    createLink(db, a.id, a.email, {
      accountId: "acc-a",
      messageId: "m1",
      entityType: "contact",
      entityId: c,
    });
    expect(
      page(await get(a, `/api/contacts/${c}/timeline?kinds=link`)).items,
    ).toHaveLength(1);
    expect(
      page(await get(b, `/api/contacts/${c}/timeline?kinds=link`)).items,
    ).toEqual([]);
  });

  it("pages with a keyset cursor: no duplicate, no skip, ties across kinds included", async () => {
    const { db, a, contact, get } = await setup();
    const c = contact(PAT);
    const rows: MailRow[] = [];
    for (let i = 0; i < 12; i++)
      rows.push(mail(`m${i}`, 1000 + (i % 3), [PAT]));
    mailScope(db).upsertMessages(a.id, rows);
    for (let i = 0; i < 8; i++) {
      db.prepare(
        "insert into tasks (contact_id, text, created_at) values (?, ?, '1970-01-01T00:00:01.001Z')",
      ).run(c, `t${i}`);
      db.prepare(
        "insert into contact_notes (contact_id, text, date) values (?, ?, '1970-01-01T00:00:01.001Z')",
      ).run(c, `n${i}`);
    }
    const all = page(
      await get(a, `/api/contacts/${c}/timeline?limit=100`),
    ).items;
    expect(all).toHaveLength(28);
    const seen: Item[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const url = `/api/contacts/${c}/timeline?limit=5${cursor ? `&cursor=${cursor}` : ""}`;
      const p = page(await get(a, url));
      expect(p.items.length).toBeLessThanOrEqual(5);
      seen.push(...p.items);
      cursor = p.nextCursor;
      pages += 1;
    } while (cursor && pages < 20);
    expect(seen.map((i) => `${i.kind}:${i.id}`)).toEqual(
      all.map((i) => `${i.kind}:${i.id}`),
    );
    expect(new Set(seen.map((i) => `${i.kind}:${i.id}`)).size).toBe(28);
  });

  it("pages stably when a row is inserted between pages", async () => {
    const { db, a, contact, get } = await setup();
    const c = contact(PAT);
    mailScope(db).upsertMessages(
      a.id,
      Array.from({ length: 6 }, (_, i) => mail(`m${i}`, 1000 + i, [PAT])),
    );
    const first = page(await get(a, `/api/contacts/${c}/timeline?limit=3`));
    mailScope(db).upsertMessages(a.id, [mail("newest", 9999, [PAT])]);
    const second = page(
      await get(
        a,
        `/api/contacts/${c}/timeline?limit=3&cursor=${first.nextCursor}`,
      ),
    );
    expect([...first.items, ...second.items].map((i) => i.id)).toEqual(
      ["m5", "m4", "m3", "m2", "m1", "m0"].slice(0, 6),
    );
  });

  it("seals the cursor so a foreign event's owner and uid never show", async () => {
    const { db, a, b, contact, get } = await setup();
    const c = contact(PAT);
    eventScope(db).upsertEvents(b.id, [
      ...["secret-uid-1", "secret-uid-2"].map((uid) => ({
        uid,
        jmapId: null,
        start: 9000,
        end: 9900,
        title: "Private",
        organizer: b.email,
        attendees: [PAT],
      })),
    ]);
    const first = page(await get(a, `/api/contacts/${c}/timeline?limit=1`));
    expect(first.nextCursor).toBeTruthy();
    const cursor = first.nextCursor as string;
    const plain = Buffer.from(cursor, "base64url").toString("latin1");
    expect(plain).not.toContain("secret-uid");
    expect(plain).not.toContain(`${b.id}:`);
    expect(plain).not.toContain('"t"');
    expect(() => JSON.parse(plain)).toThrow();
    const second = page(
      await get(a, `/api/contacts/${c}/timeline?limit=1&cursor=${cursor}`),
    );
    expect(second.items).toHaveLength(1);
    expect(second.items[0]?.id).not.toBe(first.items[0]?.id);
  });

  it("rejects a tampered or truncated cursor with 400", async () => {
    const { db, a, contact, get } = await setup();
    const c = contact(PAT);
    mailScope(db).upsertMessages(
      a.id,
      Array.from({ length: 4 }, (_, i) => mail(`m${i}`, 1000 + i, [PAT])),
    );
    const cursor = page(await get(a, `/api/contacts/${c}/timeline?limit=2`))
      .nextCursor as string;
    const flipped = Buffer.from(cursor, "base64url");
    flipped[0] = (flipped[0] ?? 0) ^ 1;
    for (const bad of [
      flipped.toString("base64url"),
      cursor.slice(0, cursor.length - 8),
      cursor.slice(0, 10),
    ]) {
      expect(
        (await get(a, `/api/contacts/${c}/timeline?cursor=${bad}`)).statusCode,
      ).toBe(400);
    }
  });

  it("gives a foreign event a stable id that is not a plain hash", async () => {
    const { db, a, b, contact, get } = await setup();
    const c = contact(PAT);
    eventScope(db).upsertEvents(b.id, [
      {
        uid: "guess-me",
        jmapId: null,
        start: 9000,
        end: 9900,
        title: "x",
        organizer: b.email,
        attendees: [PAT],
      },
    ]);
    const url = `/api/contacts/${c}/timeline`;
    const id1 = page(await get(a, url)).items[0]?.id;
    const id2 = page(await get(a, url)).items[0]?.id;
    const plainHash = createHash("sha256")
      .update(`${b.id}:guess-me`)
      .digest("hex")
      .slice(0, 16);
    expect(id1).toBe(id2);
    expect(id1).not.toBe(plainHash);
  });

  it("rejects a malformed or forged cursor and an out-of-range limit", async () => {
    const { a, contact, get } = await setup();
    const c = contact(PAT);
    const forged = Buffer.from('{"t":"x","k":"mail","i":"1"}').toString(
      "base64url",
    );
    for (const q of [
      "cursor=not*base64",
      `cursor=${forged}`,
      "cursor=AAAA",
      "limit=0",
      "limit=101",
      "limit=x",
    ]) {
      expect(
        (await get(a, `/api/contacts/${c}/timeline?${q}`)).statusCode,
        q,
      ).toBe(400);
    }
  });

  it("answers 401 without a session, 404 for a missing contact", async () => {
    const { app, a, get } = await setup();
    expect(
      (await app.inject({ method: "GET", url: "/api/contacts/1/timeline" }))
        .statusCode,
    ).toBe(401);
    expect((await get(a, "/api/contacts/999/timeline")).statusCode).toBe(404);
  });
});

describe("contact timeline performance", () => {
  it("serves the first page in under 300 ms (p95) on 10 000 mails", async () => {
    const { db, a, contact, get } = await setup();
    const heavy = contact(PAT);
    const sparse = contact(SAM);
    const rows: MailRow[] = [];
    for (let i = 0; i < 10_000; i++) {
      rows.push(
        mail(`m${i}`, 1_000_000 + i, [
          i < 5 ? SAM : PAT,
          `x${i % 50}@other.test`,
        ]),
      );
    }
    mailScope(db).upsertMessages(a.id, rows);
    for (const id of [heavy, sparse]) {
      const times: number[] = [];
      for (let i = 0; i < 40; i++) {
        const t0 = performance.now();
        const res = await get(a, `/api/contacts/${id}/timeline`);
        times.push(performance.now() - t0);
        expect(res.statusCode).toBe(200);
      }
      times.sort((x, y) => x - y);
      const p95 = times[Math.floor(times.length * 0.95) - 1]!;
      expect(p95).toBeLessThan(300);
    }
  }, 60_000);
});
