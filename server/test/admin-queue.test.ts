import { describe, expect, it } from "vitest";
import { makeAdminApp } from "./admin-helpers.ts";
import {
  auditRows,
  breakAuditStore,
  writeCalls,
} from "./admin-server-helpers.ts";
import { queuedMessageFixture } from "./fixtures/stalwart-admin/objects.ts";

const failed = (
  id: string,
  status: "TemporaryFailure" | "PermanentFailure",
) => ({
  ...queuedMessageFixture,
  id,
  returnPath: `${id}@cosmohpi.com`,
  recipients: {
    "carol/x@example.net": {
      ...queuedMessageFixture.recipients["bob@example.org"],
      retryCount: 4,
      status: {
        "@type": status,
        errorType: "unexpectedResponse",
        errorCommand: "RCPT TO",
        errorMessage: null,
        responseCode: 550,
        responseEnhanced: "5.1.1",
        responseHostname: "mx.example.net",
        responseMessage: "x".repeat(900),
      },
    },
  },
});

describe("administration: outgoing queue", () => {
  it("lists a queued message and shows its detail without the content", async () => {
    const { app, root } = await makeAdminApp();

    const list = await app.inject({
      url: "/api/admin/queue",
      headers: root.headers,
    });
    const one = await app.inject({
      url: "/api/admin/queue/q1",
      headers: root.headers,
    });

    expect(list.json()).toMatchObject({
      total: 1,
      partial: false,
      items: [
        {
          id: "q1",
          returnPath: "alice@cosmohpi.com",
          state: "scheduled",
          recipients: [{ address: "bob@example.org", status: "Scheduled" }],
        },
      ],
    });
    expect(one.json()).toMatchObject({
      id: "q1",
      receivedFromIp: "172.30.251.5",
      flags: ["authenticated"],
    });
    expect(JSON.stringify([list.json(), one.json()])).not.toMatch(/blob/i);
  });

  it("retries a queued message: the next attempt moves to now and the call is audited", async () => {
    const { app, root, fake, db } = await makeAdminApp();

    const res = await app.inject({
      method: "POST",
      url: "/api/admin/queue/q1/retry",
      headers: root.headers,
    });

    expect(res.statusCode).toBe(200);
    const stored = fake.objects("x:QueuedMessage")[0] as unknown as {
      nextRetry: string;
      recipients: Record<string, { retryDue: string }>;
    };
    expect(stored.nextRetry).not.toBe("2026-11-30T07:05:00Z");
    expect(Date.now() - Date.parse(stored.nextRetry)).toBeLessThan(60_000);
    expect(stored.recipients["bob@example.org"]!.retryDue).toBe(
      stored.nextRetry,
    );
    expect(res.json().nextRetry).toBe(stored.nextRetry);
    expect(auditRows(db, "stalwart_queue")).toMatchObject([
      { action: "update", cause: "retry" },
    ]);
  });

  it("filters by state and text, and shows the remote refusal cut to 500 characters", async () => {
    const { app, root, fake } = await makeAdminApp();
    fake.seed("x:QueuedMessage", failed("q2", "PermanentFailure") as never);
    fake.seed("x:QueuedMessage", failed("q3", "TemporaryFailure") as never);
    const get = async (query: string) =>
      (
        await app.inject({
          url: `/api/admin/queue${query}`,
          headers: root.headers,
        })
      ).json() as { items: { id: string }[] };

    expect((await get("?state=failed")).items.map((i) => i.id)).toEqual(["q2"]);
    expect((await get("?state=failing")).items.map((i) => i.id)).toEqual([
      "q3",
    ]);
    expect((await get("?q=Q3@")).items.map((i) => i.id)).toEqual(["q3"]);
    const detail = await app.inject({
      url: "/api/admin/queue/q2",
      headers: root.headers,
    });
    const rcpt = detail.json().recipients[0] as {
      error: { code: number; message: string };
    };
    expect(rcpt.error.code).toBe(550);
    expect(rcpt.error.message).toHaveLength(500);
  });

  it("retries a recipient whose address holds a slash without breaking the patch path", async () => {
    const { app, root, fake } = await makeAdminApp();
    fake.seed("x:QueuedMessage", failed("q3", "TemporaryFailure") as never);

    const res = await app.inject({
      method: "POST",
      url: "/api/admin/queue/q3/retry",
      headers: root.headers,
    });

    expect(res.statusCode).toBe(200);
    const stored = fake
      .objects("x:QueuedMessage")
      .find((m) => m.id === "q3") as unknown as {
      nextRetry: string;
      recipients: Record<string, { retryDue: string }>;
    };
    expect(Object.keys(stored.recipients)).toEqual(["carol/x@example.net"]);
    expect(stored.recipients["carol/x@example.net"]!.retryDue).toBe(
      stored.nextRetry,
    );
  });

  it("deletes a message after writing the audit entry with its envelope", async () => {
    const { app, root, fake, db } = await makeAdminApp();

    const res = await app.inject({
      method: "DELETE",
      url: "/api/admin/queue/q1",
      headers: root.headers,
    });

    expect(res.statusCode).toBe(204);
    expect(fake.objects("x:QueuedMessage")).toEqual([]);
    const [entry] = auditRows(db, "stalwart_queue");
    expect(entry).toMatchObject({ action: "delete" });
    expect(JSON.parse(entry!.before_json!)).toMatchObject({
      id: "q1",
      returnPath: "alice@cosmohpi.com",
    });
  });

  it("deletes nothing when the audit store is down", async () => {
    const { app, root, db, fake } = await makeAdminApp();
    breakAuditStore(db);
    const calls = writeCalls(fake).length;

    const res = await app.inject({
      method: "DELETE",
      url: "/api/admin/queue/q1",
      headers: root.headers,
    });

    expect(res.statusCode).toBe(500);
    expect(writeCalls(fake)).toHaveLength(calls);
    expect(fake.objects("x:QueuedMessage")).toHaveLength(1);
  });

  it("retries nothing when the audit store is down", async () => {
    const { app, root, db, fake } = await makeAdminApp();
    breakAuditStore(db);
    const calls = writeCalls(fake).length;

    const res = await app.inject({
      method: "POST",
      url: "/api/admin/queue/q1/retry",
      headers: root.headers,
    });

    expect(res.statusCode).toBe(500);
    expect(writeCalls(fake)).toHaveLength(calls);
  });

  it("answers 404 for an unknown message and 400 for an unknown filter", async () => {
    const { app, root } = await makeAdminApp();

    const one = await app.inject({
      url: "/api/admin/queue/zz",
      headers: root.headers,
    });
    const bad = await app.inject({
      url: "/api/admin/queue?state=weird&x=1",
      headers: root.headers,
    });

    expect(one.statusCode).toBe(404);
    expect(bad.statusCode).toBe(400);
  });
});

describe("administration: items to handle", () => {
  it("reports a domain without DKIM, a refused message and a stuck one", async () => {
    const { app, root, fake } = await makeAdminApp();
    fake.seed("x:QueuedMessage", failed("q2", "PermanentFailure") as never);
    fake.seed("x:QueuedMessage", failed("q3", "TemporaryFailure") as never);

    const res = await app.inject({
      url: "/api/admin/todo",
      headers: root.headers,
    });

    expect(res.statusCode).toBe(200);
    expect(
      (
        res.json() as { items: { kind: string; subjectId: string }[] }
      ).items.map((i) => `${i.kind}:${i.subjectId}`),
    ).toEqual(["domain-without-dkim:b", "queue-failed:q2", "queue-stuck:q3"]);
  });

  it("reports nothing once the domain has a key and a zone with MX", async () => {
    const { app, root } = await makeAdminApp();
    await app.inject({
      method: "POST",
      url: "/api/admin/domains/b/dkim",
      headers: root.headers,
      payload: { algorithm: "rsa" },
    });

    const res = await app.inject({
      url: "/api/admin/todo",
      headers: root.headers,
    });

    expect(res.json()).toEqual({ items: [], partial: false });
  });
});
