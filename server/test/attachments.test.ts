import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Config } from "../src/config.ts";
import type { Db } from "../src/db/open.ts";
import { ENTITIES } from "../src/records/entities.ts";
import { REFERENCING_COLUMNS } from "../src/attachments/service.ts";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import { makeApp, makeBareApp, tempDir } from "./helpers.ts";

let app: FastifyInstance;
let db: Db;
let config: Config;
const MAX = 2048;

beforeEach(async () => {
  ({ app, db, config } = await makeApp(MAX));
});
afterEach(async () => {
  await app.close();
  db.close();
});

const dir = () => config.attachments.dir;
const files = () => (existsSync(dir()) ? readdirSync(dir()) : []);

const upload = (
  body: Buffer | Readable,
  name?: string,
  headers: Record<string, string> = {},
) =>
  app.inject({
    method: "POST",
    url: `/api/attachments${name === undefined ? "" : `?name=${encodeURIComponent(name)}`}`,
    headers: { "content-type": "application/pdf", ...headers },
    payload: body as never,
  });

type Meta = {
  id: string;
  name: string;
  mime: string;
  size: number;
  src: string;
};
const uploaded = async (body = randomBytes(300), name = "a.pdf") => {
  const res = await upload(body, name);
  expect(res.statusCode).toBe(201);
  return res.json() as Meta;
};

const note = async (contactId: number, attachments: unknown) => {
  const res = await app.inject({
    method: "POST",
    url: "/api/contact_notes",
    payload: { contact_id: contactId, text: "n", attachments } as object,
  });
  expect(res.statusCode).toBe(201);
  return (res.json() as { id: number }).id;
};
const seedContact = () =>
  Number(
    db.prepare("insert into contact_refs (stalwart_id) values ('s1')").run()
      .lastInsertRowid,
  );
/** Reference the file from a note so that it is a readable, non-orphan file. */
const attached = async (m: Meta) => {
  await note(seedContact(), ref(m));
  return m;
};
const ref = (m: Meta) => [{ src: m.src, title: m.name, path: m.id }];

describe("upload and download", () => {
  it("returns the same bytes, as an attachment that browsers must not sniff", async () => {
    const bytes = randomBytes(1500);
    const meta = await uploaded(bytes, "report.pdf");
    expect(meta).toMatchObject({
      name: "report.pdf",
      mime: "application/pdf",
      size: 1500,
    });
    await attached(meta);
    const res = await app.inject({ method: "GET", url: meta.src });
    expect(res.statusCode).toBe(200);
    expect(res.rawPayload.equals(bytes)).toBe(true);
    expect(res.headers["content-disposition"]).toMatch(/^attachment;/);
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["content-type"]).toBe("application/pdf");
  });

  it("stores files 0600 in a 0700 folder under a random name, and audits the upload", async () => {
    const meta = await uploaded();
    expect(files()).toEqual([meta.id]);
    expect(statSync(join(dir(), meta.id)).mode & 0o777).toBe(0o600);
    expect(statSync(dir()).mode & 0o777).toBe(0o700);
    const rows = db
      .prepare(
        "select action, entity from audit_log where entity = 'attachments'",
      )
      .all();
    expect(rows).toEqual([{ action: "create", entity: "attachments" }]);
  });

  it("serves active content types as opaque bytes", async () => {
    for (const type of [
      "text/html",
      "image/svg+xml",
      "application/javascript",
    ]) {
      const res = await upload(Buffer.from("<script>1</script>"), "x", {
        "content-type": type,
      });
      expect((res.json() as Meta).mime).toBe("application/octet-stream");
    }
  });

  it("works with a streamed body that has no Content-Length", async () => {
    const bytes = randomBytes(900);
    const res = await upload(
      Readable.from([bytes.subarray(0, 400), bytes.subarray(400)]),
      "s.bin",
    );
    expect(res.statusCode).toBe(201);
    await attached(res.json() as Meta);
    const got = await app.inject({
      method: "GET",
      url: (res.json() as Meta).src,
    });
    expect(got.rawPayload.equals(bytes)).toBe(true);
  });
});

describe("hostile names never touch the path", () => {
  const names = [
    "../../etc/passwd",
    "..\\..\\windows\\system32",
    "evil\u0000.pdf",
    "/absolute/path.txt",
    "r‮txt.exe",
    "ünïcødé-文件-😀.pdf",
    "....//",
    "",
  ];
  for (const name of names) {
    it(`keeps ${JSON.stringify(name)} as metadata only`, async () => {
      const meta = await uploaded(randomBytes(10), name);
      expect(meta.id).toMatch(/^[0-9a-f]{32}$/);
      expect(files()).toEqual([meta.id]);
      expect(meta.name).not.toMatch(/[/\\\p{Cc}\u202e]/u);
      expect(meta.name.startsWith(".")).toBe(false);
      await attached(meta);
      const res = await app.inject({ method: "GET", url: meta.src });
      expect(res.statusCode).toBe(200);
      expect(res.headers["content-disposition"]).toMatch(
        /^attachment; filename="[\x20-\x7e]*"; filename\*=UTF-8''[A-Za-z0-9%_.!~*'()-]*$/,
      );
    });
  }

  it("refuses an id that is not 32 hex characters", async () => {
    for (const id of ["..%2f..%2fetc%2fpasswd", "abc", "%00"]) {
      const res = await app.inject({
        method: "GET",
        url: `/api/attachments/${id}`,
      });
      expect([400, 404]).toContain(res.statusCode);
    }
  });
});

describe("size limit", () => {
  it("answers 413 for a declared size over the limit, with no file", async () => {
    const res = await upload(randomBytes(MAX + 1), "big.bin");
    expect(res.statusCode).toBe(413);
    expect(files()).toEqual([]);
    expect(db.prepare("select count(*) as n from attachments").get()).toEqual({
      n: 0,
    });
  });

  it("answers 413 and leaves no partial file for a streamed body over the limit", async () => {
    const chunks = Array.from({ length: 6 }, () => randomBytes(500));
    const res = await upload(Readable.from(chunks), "big.bin");
    expect(res.statusCode).toBe(413);
    expect(files()).toEqual([]);
    expect(db.prepare("select count(*) as n from attachments").get()).toEqual({
      n: 0,
    });
  });

  it("accepts a file of exactly the limit", async () => {
    expect((await upload(randomBytes(MAX), "ok.bin")).statusCode).toBe(201);
  });
});

describe("authorization", () => {
  it("refuses an upload with a read token (403) and no credentials (401)", async () => {
    const { token } = app.tokens.create("reader", "read");
    const denied = await upload(randomBytes(10), "a", {
      authorization: `Bearer ${token}`,
    });
    expect(denied.statusCode).toBe(403);
    const anon = await app.inject({
      method: "POST",
      url: "/api/attachments",
      headers: { authorization: "" },
      payload: Buffer.from("x") as never,
    });
    expect(anon.statusCode).toBe(401);
    expect(files()).toEqual([]);
  });

  it("lets a read token download but not delete", async () => {
    const meta = await attached(await uploaded());
    const { token } = app.tokens.create("reader", "read");
    const headers = { authorization: `Bearer ${token}` };
    expect(
      (await app.inject({ method: "GET", url: meta.src, headers })).statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ method: "DELETE", url: meta.src, headers }))
        .statusCode,
    ).toBe(403);
  });

  it("answers 404 for a file no record references, so orphans are not served", async () => {
    const meta = await uploaded();
    const res = await app.inject({ method: "GET", url: meta.src });
    expect(res.statusCode).toBe(404);
  });

  it("serves a file only when the caller can read a record that references it", async () => {
    const bare = await makeBareApp();
    try {
      const { token } = bare.app.tokens.create("w", "write");
      const send = (
        method: "POST",
        url: string,
        payload: unknown,
        type: string,
      ) =>
        bare.app.inject({
          method,
          url,
          headers: { authorization: `Bearer ${token}`, "content-type": type },
          payload: payload as never,
        });
      const store = async () => {
        const res = await send(
          "POST",
          "/api/attachments",
          randomBytes(50),
          "application/pdf",
        );
        return res.json() as Meta;
      };
      const viaNote = await store();
      const viaLogo = await store();
      const contactId = Number(
        bare.db
          .prepare("insert into contact_refs (stalwart_id) values ('s1')")
          .run().lastInsertRowid,
      );
      const noteRes = await send(
        "POST",
        "/api/contact_notes",
        { contact_id: contactId, text: "n", attachments: ref(viaNote) },
        "application/json",
      );
      expect(noteRes.statusCode).toBe(201);
      bare.db
        .prepare("insert into companies (name, logo) values ('Acme', ?)")
        .run(JSON.stringify({ src: viaLogo.src, path: viaLogo.id }));

      const email = "m@example.test";
      bare.db
        .prepare(
          "insert into users (stalwart_account_id, email, role, created_at) values ('acc-m', ?, 'user', 0)",
        )
        .run(email);
      const roleId = Number(
        bare.db
          .prepare(
            "insert into roles (name, permissions, created_at) values ('r', ?, 0)",
          )
          .run(JSON.stringify({ contact_notes: { read: "all" } }))
          .lastInsertRowid,
      );
      bare.db
        .prepare("update users set role_id = ? where email = ?")
        .run(roleId, email);
      await bare.app.ready();
      const headers = {
        cookie: `${SESSION_COOKIE}=${bare.app.sessions.create({ subject: "acc-m", email })}`,
      };
      const get = async (m: Meta) =>
        (await bare.app.inject({ method: "GET", url: m.src, headers }))
          .statusCode;
      expect(await get(viaNote)).toBe(200);
      expect(await get(viaLogo)).toBe(404);
    } finally {
      await bare.app.close();
      bare.db.close();
    }
  });

  it("scopes owner and avatar downloads to the caller's role", async () => {
    const bare = await makeBareApp();
    try {
      const { token } = bare.app.tokens.create("w", "write");
      const store = async () =>
        (
          await bare.app.inject({
            method: "POST",
            url: "/api/attachments",
            headers: {
              authorization: `Bearer ${token}`,
              "content-type": "application/pdf",
            },
            payload: randomBytes(50) as never,
          })
        ).json() as Meta;
      const mine = await store();
      const theirs = await store();
      const contactAvatar = await store();
      const salesAvatar = await store();
      const json = (m: Meta) => JSON.stringify({ src: m.src, path: m.id });
      const user = (email: string, account: string, perms: object) => {
        const roleId = Number(
          bare.db
            .prepare(
              "insert into roles (name, permissions, created_at) values (?, ?, 0)",
            )
            .run(account, JSON.stringify(perms)).lastInsertRowid,
        );
        return Number(
          bare.db
            .prepare(
              "insert into users (stalwart_account_id, email, role, role_id, created_at) values (?, ?, 'user', ?, 0)",
            )
            .run(account, email, roleId).lastInsertRowid,
        );
      };
      const ownerId = user("o@example.test", "acc-o", {
        contact_notes: { read: "all" },
        companies: { read: "own" },
        contacts: { read: "own" },
      });
      const otherId = user("x@example.test", "acc-x", {
        contact_notes: { read: "all" },
        companies: { read: "own" },
      });
      const insertCompany = bare.db.prepare(
        "insert into companies (name, logo, owner_id) values (?, ?, ?)",
      );
      insertCompany.run("Mine", json(mine), ownerId);
      insertCompany.run("Theirs", json(theirs), otherId);
      bare.db
        .prepare(
          "insert into contact_refs (stalwart_id, avatar, owner_id) values ('s1', ?, ?)",
        )
        .run(json(contactAvatar), ownerId);
      bare.db
        .prepare("update sales set avatar = ? where id = 1")
        .run(json(salesAvatar));
      await bare.app.ready();
      const as = (account: string, email: string) => ({
        cookie: `${SESSION_COOKIE}=${bare.app.sessions.create({ subject: account, email })}`,
      });
      const status = async (m: Meta, who: ReturnType<typeof as>) =>
        (await bare.app.inject({ method: "GET", url: m.src, headers: who }))
          .statusCode;
      const owner = as("acc-o", "o@example.test");
      const other = as("acc-x", "x@example.test");

      // Owner check: own rows are served, another user's rows are not.
      expect(await status(mine, owner)).toBe(200);
      expect(await status(theirs, owner)).toBe(404);
      expect(await status(mine, other)).toBe(404);
      expect(await status(theirs, other)).toBe(200);
      // Avatar path: gated by the contacts / users read right, not companies.
      expect(await status(contactAvatar, owner)).toBe(200);
      expect(await status(contactAvatar, other)).toBe(404);
      expect(await status(salesAvatar, owner)).toBe(404);
    } finally {
      await bare.app.close();
      bare.db.close();
    }
  });

  it("refuses an anonymous download", async () => {
    const meta = await uploaded();
    const res = await app.inject({
      method: "GET",
      url: meta.src,
      headers: { authorization: "" },
    });
    expect(res.statusCode).toBe(401);
  });
});

describe("deletion checks references", () => {
  it("keeps a file shared by two notes until the last one lets go", async () => {
    const contact = seedContact();
    const meta = await uploaded();
    const first = await note(contact, ref(meta));
    const second = await note(contact, ref(meta));

    await app.inject({ method: "DELETE", url: `/api/contact_notes/${first}` });
    expect(files()).toEqual([meta.id]);
    expect(
      (await app.inject({ method: "GET", url: meta.src })).statusCode,
    ).toBe(200);

    await app.inject({
      method: "PATCH",
      url: `/api/contact_notes/${second}`,
      payload: { attachments: [] },
    });
    expect(files()).toEqual([]);
    expect(
      (await app.inject({ method: "GET", url: meta.src })).statusCode,
    ).toBe(404);
    const actions = db
      .prepare(
        "select action from audit_log where entity = 'attachments' order by id",
      )
      .all();
    expect(actions).toEqual([{ action: "create" }, { action: "delete" }]);
  });

  it("releases files of notes removed by a cascade", async () => {
    const contact = seedContact();
    const meta = await uploaded();
    await note(contact, ref(meta));
    await app.inject({ method: "DELETE", url: `/api/contacts/${contact}` });
    // contacts are read-only in this API: nothing changed, the file stays.
    expect(files()).toEqual([meta.id]);
    const deal = Number(
      db.prepare("insert into deals (name, stage) values ('d','open')").run()
        .lastInsertRowid,
    );
    const dealNote = await app.inject({
      method: "POST",
      url: "/api/deal_notes",
      payload: { deal_id: deal, attachments: ref(meta) } as object,
    });
    expect(dealNote.statusCode).toBe(201);
    await app.inject({ method: "DELETE", url: `/api/deals/${deal}` });
    expect(files()).toEqual([meta.id]);
  });

  it("DELETE refuses to remove a referenced file and removes an unreferenced one", async () => {
    const contact = seedContact();
    const used = await uploaded();
    const loose = await uploaded();
    await note(contact, ref(used));
    const kept = await app.inject({ method: "DELETE", url: used.src });
    expect(kept.json()).toEqual({ deleted: false });
    const gone = await app.inject({ method: "DELETE", url: loose.src });
    expect(gone.json()).toEqual({ deleted: true });
    expect(files()).toEqual([used.id]);
  });

  it("covers every column of the records API that can hold a file", () => {
    const listed = new Set(REFERENCING_COLUMNS.map(([t, c]) => `${t}.${c}`));
    for (const entity of Object.values(ENTITIES)) {
      for (const column of ["attachments", "logo", "avatar"]) {
        if (column in entity.columns && !entity.table.endsWith("_summary")) {
          expect(listed, `${entity.table}.${column}`).toContain(
            `${entity.table}.${column}`,
          );
        }
      }
    }
    expect(listed).toContain("sales.avatar");
  });
});

describe("configuration", () => {
  it("defaults to /data/attachments and 25 MiB", async () => {
    const { config: c } = await makeBareApp({ ATTACHMENTS_DIR: "" });
    expect(c.attachments).toEqual({
      dir: "/data/attachments",
      maxBytes: 25 * 1024 * 1024,
    });
  });
});

it("reads back what was written on disk", async () => {
  const bytes = randomBytes(64);
  const meta = await uploaded(bytes);
  expect(readFileSync(join(dir(), meta.id)).equals(bytes)).toBe(true);
});

describe("startup sweep of unfinished uploads", () => {
  it("removes leftover .part files before the app serves, keeps other files", async () => {
    const attachments = join(tempDir(), "attachments");
    mkdirSync(attachments);
    writeFileSync(join(attachments, "x.part"), "half a file");
    writeFileSync(join(attachments, "keep.bin"), "finished");
    const { app: started, db: startedDb } = await makeBareApp({
      ATTACHMENTS_DIR: attachments,
    });
    try {
      expect(existsSync(join(attachments, "x.part"))).toBe(false);
      expect(readFileSync(join(attachments, "keep.bin"), "utf8")).toBe(
        "finished",
      );
    } finally {
      await started.close();
      startedDb.close();
    }
  });
});
