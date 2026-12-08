import { afterEach, describe, expect, it } from "vitest";
import { makeContactsApp } from "./contacts-helpers.ts";

let ctx: Awaited<ReturnType<typeof makeContactsApp>> | undefined;
afterEach(async () => {
  await ctx?.close();
  ctx = undefined;
});
const setup = async () => (ctx = await makeContactsApp());

const merge = (
  c: NonNullable<typeof ctx>,
  headers: Record<string, string>,
  payload: unknown,
) =>
  c.app.inject({
    method: "POST",
    url: "/api/contacts/merge",
    headers,
    payload: payload as object,
  });

const count = (c: NonNullable<typeof ctx>, sql: string, ...args: number[]) =>
  (c.db.prepare(sql).get(...args) as { n: number }).n;

const cardEmails = (c: NonNullable<typeof ctx>, stalwartId: string) =>
  Object.values(
    (c.server.card(stalwartId)!.emails ?? {}) as Record<
      string,
      { address: string }
    >,
  )
    .map((e) => e.address)
    .sort();

/** Winner "Ada" and loser "Ada L." with data on both sides. */
function seedPair(c: NonNullable<typeof ctx>) {
  const winner = c.seedContact("Ada", "Lovelace", "ada@x.example");
  const loser = c.seedContact("Ada", "L.", "countess@y.example");
  c.db
    .prepare(
      "update contact_refs set tags = '[1,2]', first_seen = '2026-03-01', last_seen = '2026-04-01' where id = ?",
    )
    .run(winner.id);
  c.db
    .prepare(
      `update contact_refs set tags = '[2,3]', first_seen = '2026-01-01', last_seen = '2026-06-01',
         title = 'Countess', status = 'hot', phone_jsonb = '[{"number":"+33102030405","type":"Home"}]'
       where id = ?`,
    )
    .run(loser.id);
  c.db
    .prepare(
      "insert into contact_notes (contact_id, text) values (?, 'a'), (?, 'b')",
    )
    .run(loser.id, winner.id);
  c.db
    .prepare("insert into tasks (contact_id, text) values (?, 'call')")
    .run(loser.id);
  c.db
    .prepare(
      `insert into deals (name, stage, contact_ids) values
         ('Both', 'lead', ?), ('Loser only', 'lead', ?), ('Unrelated', 'lead', '[99]')`,
    )
    .run(JSON.stringify([loser.id, winner.id]), JSON.stringify([loser.id]));
  c.db
    .prepare(
      `insert into appointments (uid, organizer_account_id, contact_id, resource_href)
       values (?, 'acc-a', ?, '/dav/ev.ics')`,
    )
    .run(`ev-${loser.id}`, loser.id);
  return { winner, loser };
}

describe("contact merge", () => {
  it("moves notes, tasks and deals to the winner, adds the loser's details, and deletes the loser everywhere", async () => {
    const c = await setup();
    const { winner, loser } = seedPair(c);

    const res = await merge(c, c.a.headers, {
      loser_id: loser.id,
      winner_id: winner.id,
    });

    expect(res.statusCode).toBe(200);
    // The winner keeps its values and takes what it lacks.
    expect(res.json()).toMatchObject({
      id: winner.id,
      first_name: "Ada",
      last_name: "Lovelace",
      title: "Countess",
      status: "hot",
      tags: [1, 2, 3],
      first_seen: "2026-01-01",
      last_seen: "2026-06-01",
      email_jsonb: [
        { email: "ada@x.example", type: "Other" },
        { email: "countess@y.example", type: "Other" },
      ],
      phone_jsonb: [{ number: "+33102030405", type: "Home" }],
    });
    // Same on Stalwart: the winner's card has both addresses, the loser's is gone.
    expect(cardEmails(c, winner.stalwartId)).toEqual([
      "ada@x.example",
      "countess@y.example",
    ]);
    expect(c.server.card(loser.stalwartId)).toBeUndefined();
    // Nothing is left on the loser; everything is on the winner.
    expect(
      count(c, "select count(*) as n from contact_refs where id = ?", loser.id),
    ).toBe(0);
    expect(
      count(
        c,
        "select count(*) as n from contact_notes where contact_id = ?",
        winner.id,
      ),
    ).toBe(2);
    expect(
      count(
        c,
        "select count(*) as n from tasks where contact_id = ?",
        winner.id,
      ),
    ).toBe(1);
    expect(
      c.db
        .prepare("select contact_id from appointments where uid = ?")
        .get(`ev-${loser.id}`),
    ).toEqual({ contact_id: winner.id });
    const deals = c.db
      .prepare("select name, contact_ids from deals order by id")
      .all() as { name: string; contact_ids: string }[];
    expect(deals).toEqual([
      { name: "Both", contact_ids: JSON.stringify([winner.id]) },
      { name: "Loser only", contact_ids: JSON.stringify([winner.id]) },
      { name: "Unrelated", contact_ids: "[99]" },
    ]);
  });

  it("writes the audit entries, the loser's snapshot included, before the destroy call", async () => {
    const c = await setup();
    const { winner, loser } = seedPair(c);

    await merge(c, c.a.headers, { loser_id: loser.id, winner_id: winner.id });

    const rows = c.db
      .prepare(
        "select action, entity, record_id, cause, before_json from audit_log order by id",
      )
      .all() as {
      action: string;
      entity: string;
      record_id: number;
      cause: string;
      before_json: string;
    }[];
    const cause = `merge:contacts:${loser.id}->${winner.id}`;
    expect(
      rows
        .filter((r) => r.cause === cause)
        .map((r) => `${r.action}:${r.entity}`),
    ).toEqual(
      expect.arrayContaining([
        "update:contact_notes",
        "update:tasks",
        "update:deals",
        "update:contacts",
        "delete:contacts",
      ]),
    );
    const snapshot = rows.find(
      (r) => r.action === "delete" && r.entity === "contacts",
    )!;
    expect(snapshot.record_id).toBe(loser.id);
    expect(JSON.parse(snapshot.before_json)).toMatchObject({
      stalwart_id: loser.stalwartId,
      last_name: "L.",
    });
  });

  it("keeps the winner's owner and lets any signed-in user, and the super-admin, merge (as for edit and delete)", async () => {
    const c = await setup();
    const { winner, loser } = seedPair(c);
    c.db
      .prepare(
        "update contact_refs set owner_id = (select id from users where email = ?) where id = ?",
      )
      .run(c.b.email, winner.id);
    c.db
      .prepare(
        "update contact_refs set owner_id = (select id from users where email = ?) where id = ?",
      )
      .run(c.root.email, loser.id);

    const res = await merge(c, c.a.headers, {
      loser_id: loser.id,
      winner_id: winner.id,
    });

    expect(res.statusCode).toBe(200);
    const owner = c.db
      .prepare("select id from users where email = ?")
      .get(c.b.email) as { id: number };
    expect(res.json().owner_id).toBe(owner.id);
    const second = seedPair(c);
    const byRoot = await merge(c, c.root.headers, {
      loser_id: second.loser.id,
      winner_id: second.winner.id,
    });
    expect(byRoot.statusCode).toBe(200);
  });

  it("answers 401 without a session and holds a token's merge for approval, and changes nothing", async () => {
    const c = await setup();
    const { winner, loser } = seedPair(c);
    const payload = { loser_id: loser.id, winner_id: winner.id };

    const anonymous = await merge(
      c,
      { origin: "http://localhost:80", "sec-fetch-site": "same-origin" },
      payload,
    );
    const token = await merge(c, c.tokenHeaders, payload);

    expect(anonymous.statusCode).toBe(401);
    // A key's merge waits for an approval (approvals.test.ts): nothing runs now.
    expect(token.statusCode).toBe(202);
    expect(count(c, "select count(*) as n from contact_refs")).toBe(2);
    expect(
      count(
        c,
        "select count(*) as n from contact_notes where contact_id = ?",
        loser.id,
      ),
    ).toBe(1);
    expect(c.server.apiCalls("ContactCard/set")).toHaveLength(0);
  });

  it("answers 404 for an unknown loser or winner, 400 for the same id, an unknown field or a bad id, with no Stalwart call", async () => {
    const c = await setup();
    const { winner, loser } = seedPair(c);
    const call = async (payload: unknown) =>
      (await merge(c, c.a.headers, payload)).statusCode;

    expect(await call({ loser_id: 9999, winner_id: winner.id })).toBe(404);
    expect(await call({ loser_id: loser.id, winner_id: 9999 })).toBe(404);
    expect(await call({ loser_id: loser.id, winner_id: loser.id })).toBe(400);
    expect(
      await call({ loser_id: loser.id, winner_id: winner.id, extra: 1 }),
    ).toBe(400);
    expect(await call({ loser_id: "x", winner_id: winner.id })).toBe(400);
    expect(await call({ loser_id: loser.id })).toBe(400);
    expect(count(c, "select count(*) as n from contact_refs")).toBe(2);
    expect(c.server.apiCalls("ContactCard/set")).toHaveLength(0);
  });

  it("changes nothing when Stalwart refuses the winner's update: notes stay, no destroy, no audit", async () => {
    const c = await setup();
    const { winner, loser } = seedPair(c);
    c.server.failNext({ status: 403 });

    const res = await merge(c, c.a.headers, {
      loser_id: loser.id,
      winner_id: winner.id,
    });

    expect(res.statusCode).toBe(503);
    expect(count(c, "select count(*) as n from contact_refs")).toBe(2);
    expect(
      count(
        c,
        "select count(*) as n from contact_notes where contact_id = ?",
        loser.id,
      ),
    ).toBe(1);
    expect(
      count(
        c,
        "select count(*) as n from tasks where contact_id = ?",
        loser.id,
      ),
    ).toBe(1);
    expect(c.server.card(loser.stalwartId)).toBeDefined();
    expect(count(c, "select count(*) as n from audit_log")).toBe(0);
  });

  it("rolls back every CRM change when one of them fails: no half-moved notes, loser card untouched", async () => {
    const c = await setup();
    const { winner, loser } = seedPair(c);
    // The tasks move comes after the notes move inside the transaction.
    c.db.exec(
      "create trigger boom before update on tasks begin select raise(abort, 'boom'); end",
    );

    const res = await merge(c, c.a.headers, {
      loser_id: loser.id,
      winner_id: winner.id,
    });

    expect(res.statusCode).toBe(409);
    expect(
      count(
        c,
        "select count(*) as n from contact_notes where contact_id = ?",
        loser.id,
      ),
    ).toBe(1);
    expect(
      count(
        c,
        "select count(*) as n from contact_notes where contact_id = ?",
        winner.id,
      ),
    ).toBe(1);
    expect(
      count(
        c,
        "select count(*) as n from audit_log where cause like 'merge:%'",
      ),
    ).toBe(0);
    expect(
      c.db
        .prepare("select contact_ids from deals where name = 'Loser only'")
        .get(),
    ).toEqual({
      contact_ids: JSON.stringify([loser.id]),
    });
    expect(c.server.card(loser.stalwartId)).toBeDefined();
    expect(
      c.server
        .apiCalls("ContactCard/set")
        .every((r) => !JSON.stringify(r.body).includes("destroy")),
    ).toBe(true);
  });

  it("can be asked again when the destroy fails: everything already moved, nothing lost, then it completes", async () => {
    const c = await setup();
    // The same card details on both sides: no update of the winner's card, so the destroy is the first call.
    const winner = c.seedContact("Ada", "Lovelace", "ada@x.example");
    const loser = c.seedContact("Ada", "Lovelace", "ada@x.example");
    c.db
      .prepare("insert into contact_notes (contact_id, text) values (?, 'n')")
      .run(loser.id);
    c.server.failNext({ status: 403 });

    const first = await merge(c, c.a.headers, {
      loser_id: loser.id,
      winner_id: winner.id,
    });

    expect(first.statusCode).toBe(503);
    expect(
      count(
        c,
        "select count(*) as n from contact_notes where contact_id = ?",
        winner.id,
      ),
    ).toBe(1);
    expect(c.server.card(loser.stalwartId)).toBeDefined();
    expect(
      count(
        c,
        "select count(*) as n from audit_log where cause = 'merge-failed'",
      ),
    ).toBe(1);

    const second = await merge(c, c.a.headers, {
      loser_id: loser.id,
      winner_id: winner.id,
    });

    expect(second.statusCode).toBe(200);
    expect(c.server.card(loser.stalwartId)).toBeUndefined();
    expect(count(c, "select count(*) as n from contact_refs")).toBe(1);
    expect(
      count(
        c,
        "select count(*) as n from contact_notes where contact_id = ?",
        winner.id,
      ),
    ).toBe(1);
  });

  it("refuses a crossed merge started while another is in flight (409), loses nothing, and frees the lock afterwards", async () => {
    const c = await setup();
    const a = c.seedContact("Ada", "Lovelace", "ada@x.example");
    const b = c.seedContact("Ada", "Lovelace", "ada@x.example");
    c.server.setDelay(150);

    const [first, second] = await Promise.all([
      merge(c, c.a.headers, { loser_id: a.id, winner_id: b.id }),
      (async () => {
        await new Promise((r) => setTimeout(r, 30));
        return merge(c, c.a.headers, { loser_id: b.id, winner_id: a.id });
      })(),
    ]);

    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(409);
    expect(second.json().message).toMatch(/en cours/);
    // One card survives, on both sides.
    expect(count(c, "select count(*) as n from contact_refs")).toBe(1);
    expect(c.server.card(a.stalwartId)).toBeUndefined();
    expect(c.server.card(b.stalwartId)).toBeDefined();
    // The lock is free: another merge involving the same ids is no longer a 409.
    const third = await merge(c, c.a.headers, {
      loser_id: b.id,
      winner_id: a.id,
    });
    expect(third.statusCode).toBe(404);
  });

  it("frees the lock after a failed merge so it can be asked again", async () => {
    const c = await setup();
    const winner = c.seedContact("Ada", "Lovelace", "ada@x.example");
    const loser = c.seedContact("Ada", "Lovelace", "ada@x.example");
    c.server.failNext({ status: 403 });

    const first = await merge(c, c.a.headers, {
      loser_id: loser.id,
      winner_id: winner.id,
    });
    const second = await merge(c, c.a.headers, {
      loser_id: loser.id,
      winner_id: winner.id,
    });

    expect(first.statusCode).toBe(503);
    expect(second.statusCode).toBe(200);
  });
});
