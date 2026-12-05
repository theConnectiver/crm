import { describe, expect, it } from "vitest";
import { makeAdminApp } from "./admin-helpers.ts";
import {
  auditRows,
  breakAuditStore,
  writeCalls,
} from "./admin-server-helpers.ts";

describe("administration: aliases", () => {
  it("adds, lists, disables and removes an alias of an account", async () => {
    const { app, root, fake } = await makeAdminApp();

    const created = await app.inject({
      method: "POST",
      url: "/api/admin/accounts/d/aliases",
      headers: root.headers,
      payload: { name: "Info", domainId: "b", description: "Front desk" },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toEqual({
      key: "0",
      name: "info",
      domainId: "b",
      address: "info@cosmohpi.com",
      enabled: true,
      description: "Front desk",
    });
    expect(fake.objects("x:Account")[0]!.aliases).toMatchObject({
      "0": { name: "info", domainId: "b", enable: true },
    });

    const patched = await app.inject({
      method: "PATCH",
      url: "/api/admin/accounts/d/aliases/0",
      headers: root.headers,
      payload: { enabled: false },
    });
    expect(patched.json()).toMatchObject({ key: "0", enabled: false });

    const list = await app.inject({
      url: "/api/admin/accounts/d/aliases",
      headers: root.headers,
    });
    expect(list.json()).toMatchObject([{ address: "info@cosmohpi.com" }]);

    const removed = await app.inject({
      method: "DELETE",
      url: "/api/admin/accounts/d/aliases/0",
      headers: root.headers,
    });
    expect(removed.statusCode).toBe(204);
    expect(fake.objects("x:Account")[0]!.aliases).toEqual({});
  });

  it("lists an alias created without a description with a null description", async () => {
    const { app, root, fake } = await makeAdminApp();

    const created = await app.inject({
      method: "POST",
      url: "/api/admin/accounts/d/aliases",
      headers: root.headers,
      payload: { name: "Sales", domainId: "b" },
    });
    expect(created.statusCode).toBe(201);
    expect(fake.objects("x:Account")[0]!.aliases).toMatchObject({
      "0": { name: "sales", description: null },
    });

    const list = await app.inject({
      url: "/api/admin/accounts/d/aliases",
      headers: root.headers,
    });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toEqual([
      expect.objectContaining({
        address: "sales@cosmohpi.com",
        description: null,
      }),
    ]);
  });

  it("audits the removal before the call, with a snapshot", async () => {
    const { app, root, db, fake } = await makeAdminApp();
    await app.inject({
      method: "POST",
      url: "/api/admin/accounts/d/aliases",
      headers: root.headers,
      payload: { name: "info", domainId: "b" },
    });
    let auditedBefore: boolean | undefined;
    const original = fake.requests.push.bind(fake.requests);
    fake.requests.push = (...items) => {
      if (JSON.stringify(items[0]?.body).includes('aliases/0":null')) {
        auditedBefore = auditRows(db, "stalwart_alias").some(
          (a) => a.action === "delete",
        );
      }
      return original(...items);
    };

    await app.inject({
      method: "DELETE",
      url: "/api/admin/accounts/d/aliases/0",
      headers: root.headers,
    });

    expect(auditedBefore).toBe(true);
    expect(auditRows(db, "stalwart_alias").map((a) => a.action)).toEqual([
      "create",
      "delete",
    ]);
  });

  it("removes nothing when the audit store is down", async () => {
    const { app, root, db, fake } = await makeAdminApp();
    await app.inject({
      method: "POST",
      url: "/api/admin/accounts/d/aliases",
      headers: root.headers,
      payload: { name: "info", domainId: "b" },
    });
    breakAuditStore(db);
    const calls = writeCalls(fake).length;

    const res = await app.inject({
      method: "DELETE",
      url: "/api/admin/accounts/d/aliases/0",
      headers: root.headers,
    });

    expect(res.statusCode).toBe(500);
    expect(writeCalls(fake)).toHaveLength(calls);
    expect(fake.objects("x:Account")[0]!.aliases).toHaveProperty("0");
  });

  it("refuses unknown fields, a bad name and an unknown domain or alias", async () => {
    const { app, root, fake } = await makeAdminApp();
    const post = (payload: object) =>
      app.inject({
        method: "POST",
        url: "/api/admin/accounts/d/aliases",
        headers: root.headers,
        payload,
      });

    expect(
      (await post({ name: "a", domainId: "b", extra: 1 })).statusCode,
    ).toBe(400);
    expect((await post({ name: "a b", domainId: "b" })).statusCode).toBe(400);
    expect((await post({ name: "info", domainId: "zz" })).statusCode).toBe(422);
    expect(writeCalls(fake)).toEqual([]);
    const missing = await app.inject({
      method: "DELETE",
      url: "/api/admin/accounts/d/aliases/7",
      headers: root.headers,
    });
    expect(missing.statusCode).toBe(404);
  });
});

describe("administration: groups", () => {
  it("creates a group, adds and removes a member, then deletes it", async () => {
    const { app, root, fake, db } = await makeAdminApp();
    const call = (method: string, url: string, payload?: object) =>
      app.inject({
        method: method as "GET",
        url,
        headers: root.headers,
        payload,
      });

    const created = await call("POST", "/api/admin/groups", {
      name: "Sales",
      domainId: "b",
    });
    expect(created.statusCode).toBe(201);
    const group = created.json() as { id: string };
    expect(created.json()).toMatchObject({
      name: "sales",
      emailAddress: "sales@cosmohpi.com",
      members: [],
    });

    const joined = await call("POST", `/api/admin/groups/${group.id}/members`, {
      accountId: "d",
    });
    expect(joined.json().members).toEqual([
      { id: "d", name: "alice", emailAddress: "alice@cosmohpi.com" },
    ]);

    const listed = await call("GET", "/api/admin/groups");
    expect(listed.json()).toMatchObject([
      { id: group.id, members: [{ id: "d" }] },
    ]);

    const left = await call(
      "DELETE",
      `/api/admin/groups/${group.id}/members/d`,
    );
    expect(left.json().members).toEqual([]);

    const removed = await call("DELETE", `/api/admin/groups/${group.id}`);
    expect(removed.statusCode).toBe(204);
    expect(fake.objects("x:Account").map((a) => a.id)).toEqual(["d"]);
    expect(auditRows(db, "stalwart_group").map((a) => a.action)).toEqual([
      "create",
      "update",
      "update",
      "delete",
    ]);
  });

  it("does not delete a user account through the group route", async () => {
    const { app, root, fake } = await makeAdminApp();

    const res = await app.inject({
      method: "DELETE",
      url: "/api/admin/groups/d",
      headers: root.headers,
    });

    expect(res.statusCode).toBe(404);
    expect(fake.objects("x:Account")).toHaveLength(1);
  });

  it("deletes nothing when the audit store is down", async () => {
    const { app, root, db, fake } = await makeAdminApp();
    const created = await app.inject({
      method: "POST",
      url: "/api/admin/groups",
      headers: root.headers,
      payload: { name: "sales", domainId: "b" },
    });
    breakAuditStore(db);
    const calls = writeCalls(fake).length;

    const res = await app.inject({
      method: "DELETE",
      url: `/api/admin/groups/${created.json().id}`,
      headers: root.headers,
    });

    expect(res.statusCode).toBe(500);
    expect(writeCalls(fake)).toHaveLength(calls);
    expect(fake.objects("x:Account")).toHaveLength(2);
  });
});
