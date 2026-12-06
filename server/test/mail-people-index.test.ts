import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { rebuildAddresses } from "../src/contacts/addresses.ts";
import type { Db } from "../src/db/open.ts";
import { mailScope, type MailRow } from "../src/mail/index/mailScope.ts";
import { resolvePeople } from "../src/mail/people/people.ts";
import type { StalwartAdminClient } from "../src/stalwart/admin/index.ts";
import { makeBareApp } from "./helpers.ts";

let current: { app: FastifyInstance; db: Db } | undefined;
afterEach(async () => {
  await current?.app.close();
  current?.db.close();
  current = undefined;
});

/** A stand-in for Stalwart that counts mail calls and answers an empty mailbox and calendar. */
function fakeAdmin() {
  const calls = { mail: 0 };
  const admin = {
    mail: async () => {
      calls.mail += 1;
      return { ids: [], list: [] };
    },
    calendars: async () => ({ ids: [], list: [] }),
  } as unknown as StalwartAdminClient;
  return { admin, calls };
}

async function setup() {
  const { app, db } = await makeBareApp();
  current = { app, db };
  await app.ready();
  const user = (n: string) =>
    Number(
      db
        .prepare(
          "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, 'user', 0)",
        )
        .run(`acc-${n}`, `${n}@example.test`).lastInsertRowid,
    );
  const a = user("a");
  const b = user("b");
  let n = 0;
  const contact = (...emails: string[]) => {
    n += 1;
    const json = JSON.stringify(emails.map((email) => ({ email })));
    const id = Number(
      db
        .prepare(
          "insert into contact_refs (stalwart_id, first_name, email_jsonb) values (?, 'Zoe', ?)",
        )
        .run(`s${n}`, json).lastInsertRowid,
    );
    rebuildAddresses(db, id, json);
    return id;
  };
  return { db, a, b, contact, scope: mailScope(db) };
}

const WORK = "zoe@example.test";
const HOME = "zoe.home@example.test";

const row = (
  id: string,
  at: number,
  address: string,
  extra: Partial<MailRow> = {},
): MailRow => ({
  emailId: id,
  threadId: `t-${id}`,
  receivedAt: at,
  direction: "in",
  mailboxRole: "inbox",
  subject: `Subject ${id}`,
  hasAttachment: false,
  senderVerified: true,
  parties: [{ role: "from", address }],
  ...extra,
});

describe("resolvePeople on the mail index", () => {
  it("returns the 5 newest exchanges from all addresses of the contact, from the index, with no live mail query", async () => {
    const { db, a, contact, scope } = await setup();
    contact(WORK, HOME);
    scope.upsertMessages(a, [
      row("w1", 1000, WORK),
      row("h2", 2000, HOME, { direction: "out", mailboxRole: "sent" }),
      row("w3", 3000, WORK),
      row("h4", 4000, HOME),
      row("w5", 5000, WORK),
      row("h6", 6000, HOME),
      row("d7", 7000, HOME, { mailboxRole: "drafts" }),
    ]);
    scope.setState(a, { cursor: "c1", backfillPos: null });
    const { admin, calls } = fakeAdmin();

    const out = await resolvePeople(db, admin, "acc-a", { address: WORK });

    expect(out.exchanges?.map((e) => e.messageId)).toEqual([
      "h6",
      "w5",
      "h4",
      "w3",
      "h2",
    ]);
    expect(out.exchanges?.find((e) => e.messageId === "h2")?.direction).toBe(
      "sent",
    );
    expect(out.exchanges?.[0]?.direction).toBe("received");
    expect(calls.mail).toBe(0);
    expect(Object.keys(out.exchanges?.[0] ?? {}).sort()).toEqual([
      "date",
      "direction",
      "messageId",
      "subject",
    ]);
  });

  it("finds the contact through contact_addresses even when email_jsonb does not list the address", async () => {
    const { db, a, contact, scope } = await setup();
    const id = contact(WORK);
    db.prepare(
      "insert into contact_addresses (contact_id, address_norm, is_primary, kind) values (?, ?, 0, 'Home')",
    ).run(id, HOME);
    scope.upsertMessages(a, [row("h1", 1000, HOME)]);
    scope.setState(a, { cursor: "c1", backfillPos: null });
    const { admin } = fakeAdmin();

    const out = await resolvePeople(db, admin, "acc-a", { address: HOME });

    expect(out.contact?.id).toBe(id);
    expect(out.exchanges?.map((e) => e.messageId)).toEqual(["h1"]);
  });

  it("gives the oldest contact when two contacts share an address", async () => {
    const { db, a, contact } = await setup();
    const first = contact(WORK);
    contact(WORK);
    mailScope(db).setState(a, { cursor: "c1", backfillPos: null });
    const { admin } = fakeAdmin();

    const out = await resolvePeople(db, admin, "acc-a", { address: WORK });

    expect(out.contact?.id).toBe(first);
  });

  it("never shows user A's exchanges to user B, whose own index is empty", async () => {
    const { db, a, b, contact, scope } = await setup();
    contact(WORK, HOME);
    scope.upsertMessages(a, [row("secret", 1000, WORK)]);
    scope.setState(a, { cursor: "c1", backfillPos: null });
    scope.setState(b, { cursor: "c2", backfillPos: null });
    const { admin, calls } = fakeAdmin();

    const out = await resolvePeople(db, admin, "acc-b", { address: HOME });

    expect(out.exchanges).toEqual([]);
    expect(JSON.stringify(out)).not.toMatch(/Subject secret|secret/);
    expect(calls.mail).toBe(0);
  });

  it("answers an empty object for an unknown address", async () => {
    const { db } = await setup();
    const { admin } = fakeAdmin();

    expect(
      await resolvePeople(db, admin, "acc-a", {
        address: "nobody@example.test",
      }),
    ).toEqual({});
  });

  it("keeps the live query for a user whose index was never fed", async () => {
    const { db, contact } = await setup();
    contact(WORK);
    const { admin, calls } = fakeAdmin();

    const out = await resolvePeople(db, admin, "acc-a", { address: WORK });

    expect(out.exchanges).toEqual([]);
    expect(calls.mail).toBeGreaterThan(0);
  });
});
