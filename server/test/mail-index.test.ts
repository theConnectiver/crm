import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { authorizeMailIndexer } from "../src/auth/guard.ts";
import { isMintedActor } from "../src/auth/actor.ts";
import { ENTITIES } from "../src/records/entities.ts";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase, type Db } from "../src/db/open.ts";
import {
  createIndexWriter,
  type MailHeaders,
} from "../src/mail/index/indexWriter.ts";
import { mailScope } from "../src/mail/index/mailScope.ts";
import { purgeMailIndex } from "../src/mail/index/purge.ts";
import { tempDir } from "./helpers.ts";

const open: Db[] = [];
afterEach(() => {
  while (open.length) open.pop()!.close();
});

function setup() {
  const db = openDatabase(join(tempDir(), "crm.db"));
  open.push(db);
  migrate(db);
  const user = (email: string) =>
    Number(
      db
        .prepare(
          "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, 'user', 0)",
        )
        .run(`acc-${email}`, email).lastInsertRowid,
    );
  const a = user("a@example.test");
  const b = user("b@example.test");
  const writer = createIndexWriter(db, authorizeMailIndexer());
  return { db, a, b, writer, scope: mailScope(db) };
}

const mail = (id: string, extra: Partial<MailHeaders> = {}): MailHeaders => ({
  emailId: id,
  receivedAt: 1000,
  direction: "in",
  subject: `subject ${id}`,
  from: ["Pat@Example.TEST"],
  to: ["me@example.test"],
  ...extra,
});

const PAT = "pat@example.test";

describe("mail index schema (migration 0027)", () => {
  it("holds metadata only: no body, preview or content column", () => {
    const { db } = setup();
    const columns = [
      "mail_index",
      "mail_party",
      "mail_correspondent",
      "mail_index_state",
    ].flatMap((t) =>
      (db.pragma(`table_info(${t})`) as { name: string }[]).map((c) => c.name),
    );
    expect(columns.length).toBeGreaterThan(10);
    expect(
      columns.filter((c) => /body|preview|text|html|content|snippet/i.test(c)),
    ).toEqual([]);
  });

  it("is not an entity, so no records route or export reaches it", () => {
    expect(JSON.stringify(Object.keys(ENTITIES))).not.toMatch(/mail_/);
  });

  it("clips the subject to 200 characters and the database refuses longer", () => {
    const { a, writer, scope, db } = setup();
    writer.upsert(a, [mail("m1", { subject: "x".repeat(500) })]);
    expect(scope.getMessage(a, "m1")?.subject).toHaveLength(200);
    expect(() =>
      db
        .prepare(
          "insert into mail_index (user_id, email_id, received_at, direction, subject) values (?, 'z', 1, 'in', ?)",
        )
        .run(a, "x".repeat(201)),
    ).toThrow();
  });
});

describe("mailScope isolation (D-H3)", () => {
  it("user B never reads A's rows through any exported function", () => {
    const { a, b, writer, scope } = setup();
    writer.upsert(a, [mail("m1"), mail("m2")]);

    expect(scope.getMessage(b, "m1")).toBeNull();
    expect(scope.listByAddress(b, PAT)).toEqual([]);
    expect(scope.getCorrespondent(b, PAT)).toBeNull();
    expect(scope.listCorrespondents(b)).toEqual([]);
    expect(scope.getState(b)).toEqual({ cursor: null, backfillPos: null });
    expect(scope.listByAddress(a, PAT)).toHaveLength(2);
  });

  it("B deleting or purging cannot touch A's rows", () => {
    const { a, b, writer, scope } = setup();
    writer.upsert(a, [mail("m1")]);
    scope.deleteMessages(b, ["m1"]);
    scope.purgeUser(b);
    expect(scope.getMessage(a, "m1")).not.toBeNull();
    expect(scope.getCorrespondent(a, PAT)?.messageCount).toBe(1);
  });

  it("a write for B with the same email id does not overwrite A's row", () => {
    const { a, b, writer, scope } = setup();
    writer.upsert(a, [mail("m1", { subject: "mine" })]);
    writer.upsert(b, [mail("m1", { subject: "theirs" })]);
    expect(scope.getMessage(a, "m1")?.subject).toBe("mine");
    expect(scope.getMessage(b, "m1")?.subject).toBe("theirs");
  });

  it("two users with the same correspondent keep separate counts", () => {
    const { a, b, writer, scope } = setup();
    writer.upsert(a, [mail("m1"), mail("m2"), mail("m3")]);
    writer.upsert(b, [mail("m1")]);
    expect(scope.getCorrespondent(a, PAT)?.messageCount).toBe(3);
    expect(scope.getCorrespondent(b, PAT)?.messageCount).toBe(1);
  });

  it.each([0, -1, 1.5, Number.NaN])("refuses userId %s", (id) => {
    const { scope } = setup();
    expect(() => scope.getMessage(id, "m1")).toThrow(TypeError);
    expect(() => scope.purgeUser(id)).toThrow(TypeError);
  });
});

describe("index writer", () => {
  it("is idempotent: writing the same message twice changes nothing", () => {
    const { a, writer, scope } = setup();
    writer.upsert(a, [mail("m1")]);
    writer.upsert(a, [mail("m1")]);
    expect(scope.listByAddress(a, PAT)).toHaveLength(1);
    expect(scope.getCorrespondent(a, PAT)?.messageCount).toBe(1);
  });

  it("normalises addresses and follows a changed recipient list", () => {
    const { a, writer, scope } = setup();
    writer.upsert(a, [mail("m1", { to: ["old@example.test"] })]);
    writer.upsert(a, [mail("m1", { to: ["new@example.test"] })]);
    expect(scope.getCorrespondent(a, PAT)?.messageCount).toBe(1);
    expect(scope.getCorrespondent(a, "old@example.test")).toBeNull();
    expect(scope.getCorrespondent(a, "new@example.test")?.messageCount).toBe(1);
  });

  it("counters follow deletes and keep the latest date", () => {
    const { a, writer, scope } = setup();
    writer.upsert(a, [
      mail("m1", { receivedAt: 10 }),
      mail("m2", { receivedAt: 20 }),
    ]);
    writer.remove(a, ["m2"]);
    expect(scope.getCorrespondent(a, PAT)).toEqual({
      address: PAT,
      messageCount: 1,
      lastAt: 10,
    });
    writer.remove(a, ["m1"]);
    expect(scope.getCorrespondent(a, PAT)).toBeNull();
  });

  it("lists newest first and pages with before", () => {
    const { a, writer, scope } = setup();
    writer.upsert(a, [
      mail("m1", { receivedAt: 10 }),
      mail("m2", { receivedAt: 20 }),
      mail("m3", { receivedAt: 30 }),
    ]);
    const page = scope.listByAddress(a, PAT, { limit: 2 });
    expect(page.map((m) => m.emailId)).toEqual(["m3", "m2"]);
    const next = scope.listByAddress(a, PAT, { before: 20 });
    expect(next.map((m) => m.emailId)).toEqual(["m1"]);
  });

  it("refuses an Actor that is not the mail indexer", () => {
    const { db } = setup();
    expect(() => createIndexWriter(db, {} as never)).toThrow(TypeError);
  });
});

describe("purge", () => {
  it("removes every row of the user and only theirs", () => {
    const { db, a, b, writer, scope } = setup();
    writer.upsert(a, [mail("m1")]);
    writer.upsert(b, [mail("m1")]);
    scope.setState(a, { cursor: "s1", backfillPos: null });
    purgeMailIndex(db, a);
    for (const t of [
      "mail_index",
      "mail_party",
      "mail_correspondent",
      "mail_index_state",
    ]) {
      expect(
        db.prepare(`select count(*) n from ${t} where user_id = ?`).get(a),
      ).toEqual({ n: 0 });
    }
    expect(scope.getMessage(b, "m1")).not.toBeNull();
  });

  it("deleting the user row cascades to the index", () => {
    const { db, a, writer } = setup();
    writer.upsert(a, [mail("m1")]);
    db.prepare("delete from users where id = ?").run(a);
    expect(db.prepare("select count(*) n from mail_party").get()).toEqual({
      n: 0,
    });
  });
});

describe("index state", () => {
  it("round-trips the cursor", () => {
    const { a, scope } = setup();
    scope.setState(a, { cursor: "s1", backfillPos: "p1" });
    scope.setState(a, { cursor: "s2", backfillPos: "p1" });
    expect(scope.getState(a)).toEqual({ cursor: "s2", backfillPos: "p1" });
  });
});

describe("size", () => {
  it("stays under 5 MB per 10 000 rows", () => {
    const { db, a, writer } = setup();
    const rows = Array.from({ length: 10_000 }, (_, i) =>
      mail(`id-${i}`, {
        threadId: `t-${i % 3000}`,
        receivedAt: i,
        subject: "A typical subject line for a message".padEnd(60, "."),
        from: [`sender${i % 500}@example.test`],
        to: ["me@example.test"],
      }),
    );
    for (let i = 0; i < rows.length; i += 500) {
      writer.upsert(a, rows.slice(i, i + 500));
    }
    const pages = db
      .prepare(
        "select count(*) n from dbstat where name like 'mail\\_%' escape '\\' or name like 'sqlite\\_autoindex\\_mail\\_%' escape '\\'",
      )
      .get() as { n: number };
    const pageSize = db.pragma("page_size", { simple: true }) as number;
    expect(pages.n).toBeGreaterThan(0);
    expect(pages.n * pageSize).toBeLessThan(5 * 1024 * 1024);
  });
});

describe("single choke point (source scan)", () => {
  const SRC = join(import.meta.dirname, "..", "src");
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((n) => {
      const p = join(dir, n);
      return statSync(p).isDirectory() ? walk(p) : [p];
    });
  const sources = walk(SRC).filter((f) => f.endsWith(".ts"));
  const matching = (re: RegExp) =>
    sources
      .filter((f) => re.test(readFileSync(f, "utf8")))
      .map((f) => relative(SRC, f).replaceAll("\\", "/"))
      .sort();

  it("only mailScope names the mail_* tables", () => {
    expect(
      matching(/\bmail_(index|party|correspondent|index_state)\b/),
    ).toEqual(["mail/index/mailScope.ts"]);
  });

  it("only files under mail/ use authorizeMailIndexer", () => {
    expect(
      matching(/\bauthorizeMailIndexer\b/).filter(
        (f) => f !== "auth/guard.ts" && !f.startsWith("mail/"),
      ),
    ).toEqual([]);
  });

  it("the mail indexer Actor is minted by the guard", () => {
    expect(isMintedActor(authorizeMailIndexer())).toBe(true);
  });
});
