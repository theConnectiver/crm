import { describe, expect, it } from "vitest";
import { makeAdminApp } from "./admin-helpers.ts";
import { PRIVATE_MARKER } from "./fixtures/stalwart-admin/system-objects.ts";

type Audit = {
  actor: string | null;
  action: string;
  entity: string;
  cause: string | null;
  before_json: string | null;
  after_json: string | null;
};
const audits = (db: Awaited<ReturnType<typeof makeAdminApp>>["db"]) =>
  db
    .prepare(
      "select actor, action, entity, cause, before_json, after_json from audit_log where entity like 'stalwart_spam_%' order by id",
    )
    .all() as Audit[];

describe("administration: spam thresholds", () => {
  it("reads the thresholds from the fixture", async () => {
    const { app, root } = await makeAdminApp();
    const res = await app.inject({
      url: "/api/admin/spam/settings",
      headers: root.headers,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      enabled: true,
      scoreSpam: 5,
      scoreReject: 10,
      scoreDiscard: 15,
      greylistForMs: 86_400_000,
      trustContacts: true,
      trustReplies: true,
    });
  });

  it("writes a threshold to the fixture, reads it back, and audits before and after", async () => {
    const { app, root, fake, db } = await makeAdminApp();
    const res = await app.inject({
      method: "PATCH",
      url: "/api/admin/spam/settings",
      headers: root.headers,
      payload: { scoreSpam: 6.5, greylistForMs: null },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ scoreSpam: 6.5, greylistForMs: null });
    expect(fake.objects("x:SpamSettings")[0]).toMatchObject({
      scoreSpam: 6.5,
      greylistFor: null,
      scoreReject: 10,
    });
    const again = await app.inject({
      url: "/api/admin/spam/settings",
      headers: root.headers,
    });
    expect(again.json().scoreSpam).toBe(6.5);
    const [entry] = audits(db);
    expect(entry).toMatchObject({
      actor: `session:${root.email}`,
      action: "update",
      entity: "stalwart_spam_settings",
    });
    expect(JSON.parse(entry!.before_json!)).toMatchObject({ scoreSpam: 5 });
    expect(JSON.parse(entry!.after_json!)).toMatchObject({ scoreSpam: 6.5 });
  });

  it("refuses an empty patch and a score out of range (400) without touching Stalwart", async () => {
    const { app, root, fake } = await makeAdminApp();
    for (const payload of [{}, { scoreSpam: 101 }, { greylistForMs: -1 }]) {
      const res = await app.inject({
        method: "PATCH",
        url: "/api/admin/spam/settings",
        headers: root.headers,
        payload,
      });
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
    }
    expect(fake.requests.filter((r) => r.method === "POST")).toEqual([]);
  });

  it("never writes when Stalwart refuses the key: one 401, then no more calls", async () => {
    const { app, root, fake, db } = await makeAdminApp();
    fake.fail(401);
    const first = await app.inject({
      method: "PATCH",
      url: "/api/admin/spam/settings",
      headers: root.headers,
      payload: { scoreSpam: 7 },
    });
    expect(first.statusCode).toBe(503);
    const calls = fake.requests.length;
    const second = await app.inject({
      url: "/api/admin/spam/settings",
      headers: root.headers,
    });
    expect(second.statusCode).toBe(503);
    expect(fake.requests).toHaveLength(calls);
    expect(audits(db)).toEqual([]);
  });
});

describe("administration: spam learning", () => {
  it("reads the options and the sample count, never the trained model", async () => {
    const { app, root, fake } = await makeAdminApp();
    const res = await app.inject({
      url: "/api/admin/spam/learning",
      headers: root.headers,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      learnHamFromCard: true,
      learnHamFromReply: true,
      learnSpamFromRblHits: 2,
      learnSpamFromTraps: true,
      minHamSamples: 10,
      minSpamSamples: 10,
      holdSamplesForMs: 2_592_000_000,
      reservoirCapacity: 1000,
      trainIntervalMs: 86_400_000,
      samples: 3,
    });
    expect(res.body).not.toContain(PRIVATE_MARKER);
    const gets = JSON.stringify(
      fake.requests.filter((r) =>
        JSON.stringify(r.body ?? "").includes("x:SpamClassifier/get"),
      ),
    );
    expect(gets).toContain('"properties"');
    expect(gets).not.toContain('"model"');
  });

  it("writes an option to the fixture and audits it", async () => {
    const { app, root, fake, db } = await makeAdminApp();
    const res = await app.inject({
      method: "PATCH",
      url: "/api/admin/spam/learning",
      headers: root.headers,
      payload: {
        learnSpamFromTraps: false,
        trainIntervalMs: null,
        minHamSamples: 25,
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      learnSpamFromTraps: false,
      trainIntervalMs: null,
      minHamSamples: 25,
    });
    expect(fake.objects("x:SpamClassifier")[0]).toMatchObject({
      learnSpamFromTraps: false,
      trainInterval: null,
      minHamSamples: 25,
    });
    expect(audits(db).map((a) => [a.action, a.entity])).toEqual([
      ["update", "stalwart_spam_learning"],
    ]);
  });

  it("refuses a value outside the limits Stalwart documents (400)", async () => {
    const { app, root } = await makeAdminApp();
    for (const payload of [{ minHamSamples: 0 }, { reservoirCapacity: 50 }]) {
      const res = await app.inject({
        method: "PATCH",
        url: "/api/admin/spam/learning",
        headers: root.headers,
        payload,
      });
      expect(res.statusCode).toBe(400);
    }
  });
});

describe("administration: allow and block lists", () => {
  const senders = (list: string) =>
    `/api/admin/spam/accounts/d/senders/${list}`;

  it("adds a sender to the allow list in the fixture, lists it and removes it, audited", async () => {
    const { app, root, fake, db } = await makeAdminApp();
    const added = await app.inject({
      method: "POST",
      url: senders("allow"),
      headers: root.headers,
      payload: { address: "Friend@Partner.example" },
    });
    expect(added.statusCode).toBe(201);
    expect(added.json()).toMatchObject({ address: "friend@partner.example" });
    expect(fake.objects("x:SafeSender@d")).toHaveLength(1);
    const list = await app.inject({
      url: senders("allow"),
      headers: root.headers,
    });
    expect(list.json()).toEqual([added.json()]);
    // The block list of the same account is a separate list.
    expect(
      (
        await app.inject({ url: senders("block"), headers: root.headers })
      ).json(),
    ).toEqual([]);
    const removed = await app.inject({
      method: "DELETE",
      url: `${senders("allow")}/${added.json().id}`,
      headers: root.headers,
    });
    expect(removed.statusCode).toBe(204);
    expect(fake.objects("x:SafeSender@d")).toEqual([]);
    expect(audits(db).map((a) => [a.action, a.entity, a.actor])).toEqual([
      ["create", "stalwart_spam_allow_sender", `session:${root.email}`],
      ["delete", "stalwart_spam_allow_sender", `session:${root.email}`],
    ]);
    expect(JSON.parse(audits(db)[1]!.before_json!)).toMatchObject({
      accountId: "d",
      address: "friend@partner.example",
    });
  });

  it("accepts a whole domain written @example.org on the block list", async () => {
    const { app, root, fake } = await makeAdminApp();
    const res = await app.inject({
      method: "POST",
      url: senders("block"),
      headers: root.headers,
      payload: { address: "@spam.example" },
    });
    expect(res.statusCode).toBe(201);
    expect(fake.objects("x:BlockedSender@d")).toMatchObject([
      { address: "@spam.example" },
    ]);
  });

  it("refuses a bad address (400), a duplicate (422) and an unknown account (404)", async () => {
    const { app, root } = await makeAdminApp();
    const post = (url: string, address: string) =>
      app.inject({
        method: "POST",
        url,
        headers: root.headers,
        payload: { address },
      });
    expect((await post(senders("allow"), "not an address")).statusCode).toBe(
      400,
    );
    expect((await post(senders("allow"), "a@b.example")).statusCode).toBe(201);
    expect((await post(senders("allow"), "a@b.example")).statusCode).toBe(422);
    expect(
      (await post("/api/admin/spam/accounts/zz/senders/allow", "a@b.example"))
        .statusCode,
    ).toBe(404);
  });

  it("leaves the audit trail of a failed removal and keeps the sender", async () => {
    const { app, root, fake, db } = await makeAdminApp();
    const added = await app.inject({
      method: "POST",
      url: senders("allow"),
      headers: root.headers,
      payload: { address: "keep@partner.example" },
    });
    fake.failDestroy(409);
    const res = await app.inject({
      method: "DELETE",
      url: `${senders("allow")}/${added.json().id}`,
      headers: root.headers,
    });
    expect(res.statusCode).toBeGreaterThanOrEqual(500);
    expect(fake.objects("x:SafeSender@d")).toHaveLength(1);
    expect(audits(db).map((a) => a.cause)).toContain(
      `delete-failed:${added.json().id}`,
    );
  });

  it("manages server-wide IP lists: block, allow, list, remove", async () => {
    const { app, root, fake, db } = await makeAdminApp();
    const block = await app.inject({
      method: "POST",
      url: "/api/admin/spam/ips/block",
      headers: root.headers,
      payload: { address: "198.51.100.0/24" },
    });
    expect(block.statusCode).toBe(201);
    expect(fake.objects("x:BlockedIp")).toMatchObject([
      { address: "198.51.100.0/24", reason: "manual" },
    ]);
    const allow = await app.inject({
      method: "POST",
      url: "/api/admin/spam/ips/allow",
      headers: root.headers,
      payload: { address: "2001:db8::1", reason: "partner relay" },
    });
    expect(allow.statusCode).toBe(201);
    expect(allow.json()).toMatchObject({
      address: "2001:db8::1",
      reason: "partner relay",
    });
    const listed = await app.inject({
      url: "/api/admin/spam/ips/block",
      headers: root.headers,
    });
    expect(listed.json()).toMatchObject([
      { id: block.json().id, address: "198.51.100.0/24" },
    ]);
    const removed = await app.inject({
      method: "DELETE",
      url: `/api/admin/spam/ips/block/${block.json().id}`,
      headers: root.headers,
    });
    expect(removed.statusCode).toBe(204);
    expect(fake.objects("x:BlockedIp")).toEqual([]);
    expect(audits(db).map((a) => a.entity)).toEqual([
      "stalwart_spam_block_ip",
      "stalwart_spam_allow_ip",
      "stalwart_spam_block_ip",
    ]);
  });

  it("refuses something that is not an IP address or network (400)", async () => {
    const { app, root } = await makeAdminApp();
    for (const address of [
      "example.com",
      "10.0.0.1/33",
      "10.0.0/8",
      "::1/129",
      "1.2.3.4/8/9",
    ]) {
      const res = await app.inject({
        method: "POST",
        url: "/api/admin/spam/ips/block",
        headers: root.headers,
        payload: { address },
      });
      expect(res.statusCode, address).toBe(400);
    }
  });
});
