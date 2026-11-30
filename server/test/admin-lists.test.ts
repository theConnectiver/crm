import { describe, expect, it } from "vitest";
import { makeAdminApp } from "./admin-helpers.ts";
import {
  auditRows,
  breakAuditStore,
  writeCalls,
} from "./admin-server-helpers.ts";

describe("administration: mailing lists", () => {
  it("creates a list, adds and removes members, and deletes it", async () => {
    const { app, root, fake, db } = await makeAdminApp();
    const call = (method: string, url: string, payload?: object) =>
      app.inject({
        method: method as "GET",
        url,
        headers: root.headers,
        payload,
      });

    const created = await call("POST", "/api/admin/lists", {
      name: "News",
      domainId: "b",
      description: "Newsletter",
      recipients: ["Bob@Example.org"],
    });
    expect(created.statusCode).toBe(201);
    const { id } = created.json() as { id: string };
    expect(created.json()).toMatchObject({
      name: "news",
      emailAddress: "news@cosmohpi.com",
      recipients: ["bob@example.org"],
    });

    const added = await call("POST", `/api/admin/lists/${id}/recipients`, {
      address: "carol@example.org",
    });
    expect(added.json().recipients).toEqual([
      "bob@example.org",
      "carol@example.org",
    ]);
    expect(fake.objects("x:MailingList")[0]!.recipients).toEqual({
      "bob@example.org": true,
      "carol@example.org": true,
    });

    const edited = await call("PATCH", `/api/admin/lists/${id}`, {
      description: null,
    });
    expect(edited.json().description).toBeNull();

    const removed = await call(
      "DELETE",
      `/api/admin/lists/${id}/recipients/bob%40example.org`,
    );
    expect(removed.json().recipients).toEqual(["carol@example.org"]);

    const listed = await call("GET", "/api/admin/lists");
    expect(listed.json()).toMatchObject([{ id, name: "news" }]);

    expect((await call("DELETE", `/api/admin/lists/${id}`)).statusCode).toBe(
      204,
    );
    expect(fake.objects("x:MailingList")).toEqual([]);
    expect(auditRows(db, "stalwart_list").map((a) => a.action)).toEqual([
      "create",
      "update",
      "update",
      "update",
      "delete",
    ]);
  });

  it("deletes nothing when the audit store is down", async () => {
    const { app, root, db, fake } = await makeAdminApp();
    const created = await app.inject({
      method: "POST",
      url: "/api/admin/lists",
      headers: root.headers,
      payload: { name: "news", domainId: "b" },
    });
    breakAuditStore(db);
    const calls = writeCalls(fake).length;

    const res = await app.inject({
      method: "DELETE",
      url: `/api/admin/lists/${created.json().id}`,
      headers: root.headers,
    });

    expect(res.statusCode).toBe(500);
    expect(writeCalls(fake)).toHaveLength(calls);
    expect(fake.objects("x:MailingList")).toHaveLength(1);
  });

  it("refuses unknown fields and addresses that are not plain emails", async () => {
    const { app, root, fake } = await makeAdminApp();
    const post = (payload: object) =>
      app.inject({
        method: "POST",
        url: "/api/admin/lists",
        headers: root.headers,
        payload,
      });

    expect(
      (await post({ name: "news", domainId: "b", owner: "x" })).statusCode,
    ).toBe(400);
    expect(
      (await post({ name: "news", domainId: "b", recipients: ["a/b@x.org"] }))
        .statusCode,
    ).toBe(400);
    expect(
      (await post({ name: "news", domainId: "b", recipients: ["a~b@x.org"] }))
        .statusCode,
    ).toBe(400);
    expect(writeCalls(fake)).toEqual([]);
  });

  it("answers 404 for an unknown list or member", async () => {
    const { app, root } = await makeAdminApp();
    const created = await app.inject({
      method: "POST",
      url: "/api/admin/lists",
      headers: root.headers,
      payload: { name: "news", domainId: "b" },
    });

    const list = await app.inject({
      url: "/api/admin/lists/zz",
      headers: root.headers,
    });
    const member = await app.inject({
      method: "DELETE",
      url: `/api/admin/lists/${created.json().id}/recipients/nobody%40x.org`,
      headers: root.headers,
    });

    expect(list.statusCode).toBe(404);
    expect(member.statusCode).toBe(404);
  });
});
