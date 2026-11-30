import { describe, expect, it } from "vitest";
import { makeAdminApp } from "./admin-helpers.ts";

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
      "select actor, action, entity, cause, before_json, after_json from audit_log where entity like 'stalwart_%' order by id",
    )
    .all() as Audit[];

describe("administration: domains", () => {
  it("lists the domains of Stalwart for the super-admin", async () => {
    const { app, root } = await makeAdminApp();
    const res = await app.inject({
      url: "/api/admin/domains",
      headers: root.headers,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject([
      { id: "b", name: "cosmohpi.com", enabled: true },
    ]);
  });

  it("creates a domain that then appears in the fixture, and audits it", async () => {
    const { app, root, fake, db } = await makeAdminApp();
    const res = await app.inject({
      method: "POST",
      url: "/api/admin/domains",
      headers: root.headers,
      payload: { name: "Example.ORG", description: "Test" },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      name: "example.org",
      description: "Test",
      enabled: true,
    });
    const list = await app.inject({
      url: "/api/admin/domains",
      headers: root.headers,
    });
    expect(list.json().map((d: { name: string }) => d.name)).toEqual([
      "cosmohpi.com",
      "example.org",
    ]);
    expect(
      fake.requests.some((r) => JSON.stringify(r.body).includes("example.org")),
    ).toBe(true);
    expect(audits(db)).toMatchObject([
      { action: "create", actor: `session:${root.email}` },
    ]);
  });

  it("refuses an invalid name (400) and a name that already exists (422)", async () => {
    const { app, root } = await makeAdminApp();
    const post = (name: string) =>
      app.inject({
        method: "POST",
        url: "/api/admin/domains",
        headers: root.headers,
        payload: { name },
      });
    expect((await post("not a domain")).statusCode).toBe(400);
    expect((await post("cosmohpi.com")).statusCode).toBe(422);
  });

  it("edits a domain", async () => {
    const { app, root, db } = await makeAdminApp();
    const res = await app.inject({
      method: "PATCH",
      url: "/api/admin/domains/b",
      headers: root.headers,
      payload: { description: "Renamed", enabled: false },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      description: "Renamed",
      enabled: false,
    });
    expect(audits(db)).toMatchObject([{ action: "update" }]);
    const empty = await app.inject({
      method: "PATCH",
      url: "/api/admin/domains/b",
      headers: root.headers,
      payload: {},
    });
    expect(empty.statusCode).toBe(400);
  });

  it("answers 404 for an unknown domain", async () => {
    const { app, root } = await makeAdminApp();
    for (const [method, url] of [
      ["GET", "/api/admin/domains/zz"],
      ["PATCH", "/api/admin/domains/zz"],
      ["DELETE", "/api/admin/domains/zz"],
    ] as const) {
      const res = await app.inject({
        method,
        url,
        headers: root.headers,
        payload: method === "PATCH" ? { enabled: true } : undefined,
      });
      expect(res.statusCode, `${method} ${url}`).toBe(404);
    }
  });

  it("writes the audit entry with the snapshot before the destroy call, with no confirmation step", async () => {
    const { app, root, fake, db } = await makeAdminApp();
    // The destroy call must find the audit entry already written.
    let auditedBeforeDestroy: boolean | undefined;
    const original = fake.requests.push.bind(fake.requests);
    fake.requests.push = (...items) => {
      for (const item of items) {
        if (JSON.stringify(item.body ?? "").includes('"destroy"')) {
          auditedBeforeDestroy = audits(db).some((a) => a.action === "delete");
        }
      }
      return original(...items);
    };
    const res = await app.inject({
      method: "DELETE",
      url: "/api/admin/domains/b",
      headers: root.headers,
    });
    expect(res.statusCode).toBe(204);
    expect(auditedBeforeDestroy).toBe(true);
    const [entry] = audits(db);
    expect(entry).toMatchObject({
      action: "delete",
      entity: "stalwart_domain",
    });
    expect(JSON.parse(entry!.before_json!)).toMatchObject({
      id: "b",
      name: "cosmohpi.com",
    });
    // The snapshot is the explicit view, not the raw Stalwart object.
    expect(Object.keys(JSON.parse(entry!.before_json!)).sort()).toEqual([
      "aliases",
      "createdAt",
      "description",
      "enabled",
      "id",
      "name",
    ]);
    const list = await app.inject({
      url: "/api/admin/domains",
      headers: root.headers,
    });
    expect(list.json()).toEqual([]);
  });

  it("keeps the trail and reports the failure when Stalwart refuses the delete", async () => {
    const { app, root, fake, db } = await makeAdminApp();
    fake.failDestroy(409);
    const res = await app.inject({
      method: "DELETE",
      url: "/api/admin/domains/b",
      headers: root.headers,
    });
    expect(res.statusCode).toBeGreaterThanOrEqual(500);
    expect(audits(db).map((a) => a.action)).toEqual(["delete", "update"]);
    expect(audits(db)[1]!.cause).toBe("delete-failed:b");
  });
});
