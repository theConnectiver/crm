import { afterEach, describe, expect, it } from "vitest";
import { makePhonesApp } from "./phones-helpers.ts";

let ctx: Awaited<ReturnType<typeof makePhonesApp>> | undefined;
afterEach(async () => {
  await ctx?.close();
  ctx = undefined;
});

const base = (accountId: string) => `/api/phones/app-passwords/${accountId}`;

async function create(
  who: { accountId: string; headers: Record<string, string> },
  description = "iPhone de Fabrizio",
) {
  return ctx!.app.inject({
    method: "POST",
    url: base(who.accountId),
    headers: who.headers,
    payload: { description },
  });
}

describe("app passwords (AP1)", () => {
  it("creates a password and shows its secret once, in the create answer only", async () => {
    ctx = await makePhonesApp();
    const { app, a } = ctx;
    const res = await create(a);
    expect(res.statusCode).toBe(201);
    const made = res.json();
    expect(made).toMatchObject({
      description: "iPhone de Fabrizio",
      createdAt: "2026-11-30T10:00:00Z",
    });
    expect(made.secret).toMatch(/^app-secret-/);
    expect(res.headers["cache-control"]).toBe("no-store");

    const list = await app.inject({
      url: base(a.accountId),
      headers: a.headers,
    });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toEqual([
      {
        id: made.id,
        description: "iPhone de Fabrizio",
        createdAt: "2026-11-30T10:00:00Z",
        expiresAt: null,
      },
    ]);
    expect(list.body).not.toContain(made.secret);
  });

  it("never keeps the secret: not in the database, not in the logs", async () => {
    ctx = await makePhonesApp();
    const { app, db, a, logs } = ctx;
    const { secret } = (await create(a)).json();
    await app.inject({ url: base(a.accountId), headers: a.headers });

    const tables = db
      .prepare("select name from sqlite_master where type = 'table'")
      .all() as { name: string }[];
    for (const { name } of tables) {
      const rows = JSON.stringify(db.prepare(`select * from "${name}"`).all());
      expect(rows, name).not.toContain(secret);
    }
    expect(logs.join("\n")).not.toContain(secret);
  });

  it("makes a revoked password fail on the server and removes it from the list", async () => {
    ctx = await makePhonesApp();
    const { app, a, server } = ctx;
    const made = (await create(a)).json();
    expect(server.appPasswordAccepted(a.accountId, made.secret)).toBe(true);

    const res = await app.inject({
      method: "DELETE",
      url: `${base(a.accountId)}/${made.id}`,
      headers: a.headers,
    });
    expect(res.statusCode).toBe(204);
    expect(server.appPasswordAccepted(a.accountId, made.secret)).toBe(false);
    const list = await app.inject({
      url: base(a.accountId),
      headers: a.headers,
    });
    expect(list.json()).toEqual([]);
  });

  it("answers 404 when revoking a password the account does not have", async () => {
    ctx = await makePhonesApp();
    const { app, a } = ctx;
    const res = await app.inject({
      method: "DELETE",
      url: `${base(a.accountId)}/nope`,
      headers: a.headers,
    });
    expect(res.statusCode).toBe(404);
  });

  it("does not let user A list, create or revoke on B's account (403), and B's passwords stay", async () => {
    ctx = await makePhonesApp();
    const { app, a, b, server } = ctx;
    const theirs = (await create(b, "Pixel de B")).json();
    const calls = [
      { method: "GET", url: base(b.accountId) },
      { method: "POST", url: base(b.accountId), payload: { description: "x" } },
      { method: "DELETE", url: `${base(b.accountId)}/${theirs.id}` },
    ] as const;
    for (const call of calls) {
      const res = await app.inject({ ...call, headers: a.headers });
      expect(res.statusCode, `${call.method} ${call.url}`).toBe(403);
    }
    expect(server.appPasswordAccepted(b.accountId, theirs.secret)).toBe(true);
    const list = await app.inject({
      url: base(b.accountId),
      headers: b.headers,
    });
    expect(list.json()).toHaveLength(1);
  });

  it("lets the super-admin manage any account", async () => {
    ctx = await makePhonesApp();
    const { app, a, root } = ctx;
    const made = await app.inject({
      method: "POST",
      url: base(a.accountId),
      headers: root.headers,
      payload: { description: "Tablette" },
    });
    expect(made.statusCode).toBe(201);
    const list = await app.inject({
      url: base(a.accountId),
      headers: root.headers,
    });
    expect(list.json()).toHaveLength(1);
    const gone = await app.inject({
      method: "DELETE",
      url: `${base(a.accountId)}/${made.json().id}`,
      headers: root.headers,
    });
    expect(gone.statusCode).toBe(204);
  });

  it("keeps each account's passwords apart", async () => {
    ctx = await makePhonesApp();
    const { app, a, b } = ctx;
    await create(a, "Phone A");
    await create(b, "Phone B");
    const own = async (who: typeof a) =>
      (
        await app.inject({ url: base(who.accountId), headers: who.headers })
      ).json() as { description: string }[];
    expect((await own(a)).map((d) => d.description)).toEqual(["Phone A"]);
    expect((await own(b)).map((d) => d.description)).toEqual(["Phone B"]);
  });

  it("refuses an empty or blank device name and unknown body fields", async () => {
    ctx = await makePhonesApp();
    const { app, a } = ctx;
    for (const payload of [
      { description: "   " },
      { description: "x".repeat(101) },
      { description: "ok", permissions: "all" },
      {},
    ]) {
      const res = await app.inject({
        method: "POST",
        url: base(a.accountId),
        headers: a.headers,
        payload,
      });
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
    }
  });

  it("returns the user's own account id", async () => {
    ctx = await makePhonesApp();
    const res = await ctx.app.inject({
      url: "/api/phones/account",
      headers: ctx.a.headers,
    });
    expect(res.json()).toEqual({ accountId: "acc-a", email: ctx.a.email });
  });

  it("does not accept a Sluice token or the administration key in place of a session", async () => {
    ctx = await makePhonesApp();
    const { app, a, server } = ctx;
    const { token } = app.tokens.create("t", "write");
    for (const secret of [token, server.key]) {
      const res = await app.inject({
        url: base(a.accountId),
        headers: { authorization: `Bearer ${secret}` },
      });
      expect(res.statusCode).toBe(401);
    }
  });

  it("answers 503 and stops calling Stalwart after it refuses the key (no retry)", async () => {
    ctx = await makePhonesApp();
    const { app, a, server } = ctx;
    server.fail(401);
    const first = await app.inject({
      url: base(a.accountId),
      headers: a.headers,
    });
    expect(first.statusCode).toBe(503);
    const before = server.requests.length;
    const second = await app.inject({
      url: base(a.accountId),
      headers: a.headers,
    });
    expect(second.statusCode).toBe(503);
    expect(server.requests.length).toBe(before);
    expect(first.body).not.toContain(server.key);
  });
  it("answers 404 when A revokes with its own account id but B's password id, and B's password stays valid", async () => {
    ctx = await makePhonesApp();
    const { app, a, b, server } = ctx;
    const theirs = (await create(b, "Pixel de B")).json();
    const res = await app.inject({
      method: "DELETE",
      url: `${base(a.accountId)}/${theirs.id}`,
      headers: a.headers,
    });
    expect(res.statusCode).toBe(404);
    expect(server.appPasswordAccepted(b.accountId, theirs.secret)).toBe(true);
  });

  it("never puts a secret or the administration key in an error answer of the create route", async () => {
    ctx = await makePhonesApp();
    const { app, a, server } = ctx;
    const earlier = (await create(a, "Earlier")).json();
    const answers = [];
    for (const status of [401, 500, 502, 503]) {
      server.fail(status);
      answers.push(await create(a, "Broken"));
    }
    answers.push(await create(a, "   "));
    answers.push(
      await ctx.app.inject({
        method: "POST",
        url: base(a.accountId),
        headers: a.headers,
        payload: { description: "ok", extra: 1 },
      }),
    );
    for (const res of answers) {
      expect(res.statusCode).toBeGreaterThanOrEqual(400);
      expect(res.body).not.toContain(earlier.secret);
      expect(res.body).not.toContain(server.key);
      expect(res.body).not.toMatch(/app-secret-/);
      expect(res.headers["set-cookie"]).toBeUndefined();
    }
    expect(answers.some((r) => r.statusCode === 400)).toBe(true);
    expect(answers.some((r) => r.statusCode >= 500)).toBe(true);
    expect(app).toBeDefined();
  });
});
