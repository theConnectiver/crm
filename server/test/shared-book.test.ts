import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { mintActor } from "../src/auth/actor.ts";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase, type Db } from "../src/db/open.ts";
import {
  initStalwartAdmin,
  StalwartAdminKeyRefusedError,
  stalwartAs,
} from "../src/stalwart/admin/index.ts";
import { AdminKey } from "../src/stalwart/admin/key.ts";
import { JmapClient } from "../src/stalwart/client.ts";
import { migrateToSharedBook } from "../src/stalwart/migrateBook.ts";
import {
  activeSharedBookId,
  ensureSharedBook,
  shareBookWith,
} from "../src/stalwart/sharedBook.ts";
import { createMirror } from "../src/stalwart/sync.ts";
import { updateContact } from "../src/stalwart/update.ts";
import {
  FAKE_TOKEN,
  startFakeJmapServer,
  type FakeJmapOptions,
} from "./fixtures/jmap-server.ts";

const ADMIN_KEY = "adm-key-book-test.secret/=";
const PEER = { token: "peer-token-xyz", accountId: "p" };
const admin = () =>
  stalwartAs(mintActor({ subject: "t", role: "super-admin" }));

const closers: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  initStalwartAdmin(undefined);
  while (closers.length) await closers.pop()!();
});

const card = (i: number, email = `c${i}@x.example`) => ({
  "@type": "Card",
  version: "1.0",
  name: {
    "@type": "Name",
    components: [
      { "@type": "NameComponent", kind: "given", value: `First${i}` },
      { "@type": "NameComponent", kind: "surname", value: `Last${i}` },
    ],
  },
  emails: { e1: { "@type": "EmailAddress", address: email } },
});

async function setup(cards = 0, extra: FakeJmapOptions = {}) {
  const server = await startFakeJmapServer({
    adminKey: ADMIN_KEY,
    peer: PEER,
    ...extra,
  });
  closers.push(() => server.close());
  for (let i = 1; i <= cards; i++) server.seed(card(i));
  const dir = mkdtempSync(join(tmpdir(), "shared-book-"));
  const db = openDatabase(join(dir, "crm.db"));
  migrate(db);
  closers.push(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  initStalwartAdmin({
    internalUrl: server.origin,
    key: new AdminKey(ADMIN_KEY),
    allowedPublicHosts: [],
  });
  const client = new JmapClient({
    baseUrl: server.origin,
    token: FAKE_TOKEN,
    fetchImpl: fetch,
  });
  const mirror = createMirror({ db, client });
  const migrateBook = (dryRun: boolean) =>
    migrateToSharedBook({ db, client, admin: admin(), dryRun });
  return { server, db, client, mirror, migrateBook };
}

const n = (db: Db, sql: string) => (db.prepare(sql).get() as { n: number }).n;

/** Notes, tasks and a deal on some contacts, to prove the migration keeps them. */
function addCrmData(db: Db) {
  const rows = db.prepare("select id from contact_refs order by id").all() as {
    id: number;
  }[];
  for (const { id } of rows.slice(0, 20)) {
    db.prepare(
      "insert into contact_notes (contact_id, text) values (?, ?)",
    ).run(id, `note ${id}`);
    db.prepare("insert into tasks (contact_id, text) values (?, ?)").run(
      id,
      `task ${id}`,
    );
  }
  db.prepare(
    "insert into deals (name, stage, contact_ids) values ('D', 'won', ?)",
  ).run(JSON.stringify(rows.slice(0, 3).map((r) => r.id)));
}

const contactsOf = (db: Db) =>
  db
    .prepare(
      `select cr.id, cr.stalwart_id, cr.address_book_id,
         (select group_concat(text) from contact_notes where contact_id = cr.id) as notes,
         (select group_concat(text) from tasks where contact_id = cr.id) as tasks
       from contact_refs cr order by cr.id`,
    )
    .all() as {
    id: number;
    stalwart_id: string;
    address_book_id: string | null;
    notes: string | null;
    tasks: string | null;
  }[];

describe("shared book provisioning", () => {
  it("creates the book once and returns the same book on a second call", async () => {
    const { server, db } = await setup();

    const first = await ensureSharedBook({
      db,
      admin: admin(),
      accountId: "g",
    });
    const second = await ensureSharedBook({
      db,
      admin: admin(),
      accountId: "g",
    });

    expect(first.created).toBe(true);
    expect(second).toEqual({ book: first.book, created: false });
    expect(
      server
        .apiCalls("AddressBook/set")
        .filter((r) => JSON.stringify(r.body).includes('"create"')),
    ).toHaveLength(1);
  });

  it("adopts a book of the same name left by an interrupted run instead of creating another", async () => {
    const { server, db } = await setup();
    await ensureSharedBook({ db, admin: admin(), accountId: "g" });
    db.exec("delete from shared_book");

    const again = await ensureSharedBook({
      db,
      admin: admin(),
      accountId: "g",
    });

    expect(again.created).toBe(false);
    expect(server.apiCalls("AddressBook/set")).toHaveLength(1);
  });

  it("lets a second account list the same cards once the book is shared with it", async () => {
    const { server, db, client } = await setup();
    const { book } = await ensureSharedBook({
      db,
      admin: admin(),
      accountId: "g",
    });
    const peer = new JmapClient({
      baseUrl: server.origin,
      token: PEER.token,
      fetchImpl: fetch,
    });
    const asPeer = (method: string, args: object) =>
      peer.call(method, { accountId: "g", ...args });
    server.seed(card(1), book.addressBookId);
    server.seed(card(2), "ab1");
    const before = await asPeer("ContactCard/query", {});

    await shareBookWith({
      admin: admin(),
      accountId: "g",
      addressBookId: book.addressBookId,
      withAccountId: PEER.accountId,
    });
    const books = await asPeer("AddressBook/get", { ids: null });
    const peerIds = (await asPeer("ContactCard/query", {})).ids;

    expect(before.ids).toEqual([]);
    expect(books.list as { id: string; myRights: object }[]).toEqual([
      expect.objectContaining({
        id: book.addressBookId,
        myRights: {
          mayRead: true,
          mayWrite: true,
          mayDelete: false,
          mayShare: false,
        },
      }),
    ]);
    const ownerIds = (
      await client.queryContacts({
        filter: { inAddressBook: book.addressBookId },
      })
    ).ids;
    expect(peerIds).toEqual(ownerIds);
    expect(peerIds).toHaveLength(1);
  });

  it("keeps the rights of the accounts already sharing the book", async () => {
    const { server, db } = await setup();
    const { book } = await ensureSharedBook({
      db,
      admin: admin(),
      accountId: "g",
    });
    const share = (withAccountId: string) =>
      shareBookWith({
        admin: admin(),
        accountId: "g",
        addressBookId: book.addressBookId,
        withAccountId,
      });

    await share("p");
    await share("q");
    await share("p");

    const last = server.apiCalls("AddressBook/set").at(-1)!.body as {
      methodCalls: [
        string,
        { update: Record<string, { shareWith: object }> },
      ][];
    };
    expect(
      Object.keys(
        last.methodCalls[0]![1].update[book.addressBookId]!.shareWith,
      ),
    ).toEqual(["p", "q"]);
  });

  it("stops at the first 401 from Stalwart and never retries it", async () => {
    const { server, db } = await setup();
    initStalwartAdmin({
      internalUrl: server.origin,
      key: new AdminKey("wrong-key"),
      allowedPublicHosts: [],
    });
    const before = server.requests.length;

    await expect(
      ensureSharedBook({ db, admin: admin(), accountId: "g" }),
    ).rejects.toMatchObject({ status: 401 });
    await expect(
      ensureSharedBook({ db, admin: admin(), accountId: "g" }),
    ).rejects.toBeInstanceOf(StalwartAdminKeyRefusedError);

    expect(server.requests.length - before).toBe(1);
  });
});

describe("migration to the shared book", () => {
  it("copies 500 cards: counts equal, every contact keeps notes and tasks, no card twice", async () => {
    const { server, db, mirror, migrateBook } = await setup(500);
    await mirror.tick();
    addCrmData(db);
    const before = contactsOf(db);

    const report = await migrateBook(false);
    const after = contactsOf(db);
    const book = activeSharedBookId(db)!;

    expect(report).toMatchObject({
      status: "migrated",
      sourceCards: 500,
      toCopy: 500,
      toRewire: 500,
      duplicatesMerged: 0,
    });
    expect(after).toHaveLength(before.length);
    expect(after.map((r) => [r.id, r.notes, r.tasks])).toEqual(
      before.map((r) => [r.id, r.notes, r.tasks]),
    );
    expect(after.every((r) => r.address_book_id === book)).toBe(true);
    expect(new Set(after.map((r) => r.stalwart_id)).size).toBe(500);
    expect(after.some((r, i) => r.stalwart_id === before[i]!.stalwart_id)).toBe(
      false,
    );
    expect(db.prepare("select contact_ids from deals").get()).toEqual({
      contact_ids: JSON.stringify(before.slice(0, 3).map((r) => r.id)),
    });
    // 500 old cards stay in the account's own book, 500 copies sit in the shared one.
    expect(server.count()).toBe(1000);
    for (const row of after.slice(0, 5)) {
      expect(server.card(row.stalwart_id)!.addressBookIds).toEqual({
        [book]: true,
      });
    }
    const uids = after.map((r) => server.card(r.stalwart_id)!.uid);
    expect(new Set(uids).size).toBe(500);
  });

  it("does nothing on a rerun: no write to Stalwart, same rows, same audit log", async () => {
    const { server, db, mirror, migrateBook } = await setup(30);
    await mirror.tick();
    await migrateBook(false);
    const rows = contactsOf(db);
    const audit = n(db, "select count(*) as n from audit_log");
    const calls = server.requests.length;

    const again = await migrateBook(false);

    expect(again.status).toBe("already-migrated");
    expect(contactsOf(db)).toEqual(rows);
    expect(n(db, "select count(*) as n from audit_log")).toBe(audit);
    expect(server.requests.length).toBe(calls);
  });

  it("finishes an interrupted run without copying a card twice", async () => {
    const { server, db, mirror, migrateBook } = await setup(40);
    await mirror.tick();
    server.limitCreates(1);
    await expect(migrateBook(false)).rejects.toBeTruthy();
    expect(activeSharedBookId(db)).toBeNull();
    server.limitCreates(null);

    const report = await migrateBook(false);

    expect(report.status).toBe("migrated");
    expect(server.count()).toBe(80);
    expect(new Set(contactsOf(db).map((r) => r.stalwart_id)).size).toBe(40);
  });

  it("only counts in dry-run: nothing written on Stalwart or in the database", async () => {
    const { server, db, mirror, migrateBook } = await setup(25);
    await mirror.tick();
    const rows = contactsOf(db);
    const audit = n(db, "select count(*) as n from audit_log");
    server.requests.length = 0;

    const report = await migrateBook(true);

    expect(report).toEqual({
      status: "dry-run",
      sourceCards: 25,
      toCopy: 25,
      alreadyCopied: 0,
      toRewire: 25,
      duplicatesMerged: 0,
      unmatchedRows: 0,
    });
    expect(contactsOf(db)).toEqual(rows);
    expect(n(db, "select count(*) as n from audit_log")).toBe(audit);
    expect(n(db, "select count(*) as n from shared_book")).toBe(0);
    expect(server.apiCalls("ContactCard/set")).toHaveLength(0);
    expect(server.apiCalls("AddressBook/set")).toHaveLength(0);
    expect(server.count()).toBe(25);
  });

  it("merges two contacts with the same e-mail into one card and keeps both notes", async () => {
    const { server, db, mirror, migrateBook } = await setup();
    server.seed(card(1, "same@x.example"));
    server.seed(card(2, "SAME@x.example"));
    server.seed(card(3));
    await mirror.tick();
    const [a, b] = db
      .prepare("select id from contact_refs order by id")
      .all() as { id: number }[];
    db.prepare(
      "insert into contact_notes (contact_id, text) values (?, 'from a')",
    ).run(a!.id);
    db.prepare(
      "insert into contact_notes (contact_id, text) values (?, 'from b')",
    ).run(b!.id);
    db.prepare("insert into tasks (contact_id, text) values (?, 'task b')").run(
      b!.id,
    );
    db.prepare(
      "insert into deals (name, stage, contact_ids) values ('D', 'won', ?)",
    ).run(JSON.stringify([b!.id, a!.id]));

    const report = await migrateBook(false);

    expect(report).toMatchObject({
      toCopy: 2,
      duplicatesMerged: 1,
      toRewire: 2,
    });
    expect(n(db, "select count(*) as n from contact_refs")).toBe(2);
    expect(
      db
        .prepare(
          "select text from contact_notes where contact_id = ? order by text",
        )
        .all(a!.id),
    ).toEqual([{ text: "from a" }, { text: "from b" }]);
    expect(db.prepare("select contact_id from tasks").get()).toEqual({
      contact_id: a!.id,
    });
    expect(db.prepare("select contact_ids from deals").get()).toEqual({
      contact_ids: JSON.stringify([a!.id]),
    });
    expect(
      db
        .prepare(
          "select cause from audit_log where entity = 'contacts' and action = 'delete'",
        )
        .get(),
    ).toEqual({ cause: `book-migration:merged-into:${a!.id}` });
  });

  it("writes the audit entry before the first card is copied and before the rewire", async () => {
    let auditAtFirstCopy = -1;
    const holder: { db?: Db } = {};
    const { db, mirror, migrateBook } = await setup(5, {
      onMethod: (method, args) => {
        if (
          method === "ContactCard/set" &&
          args.create &&
          auditAtFirstCopy < 0
        ) {
          auditAtFirstCopy = n(
            holder.db!,
            "select count(*) as n from audit_log where cause = 'book-migration:start'",
          );
        }
      },
    });
    holder.db = db;
    await mirror.tick();

    await migrateBook(false);

    expect(auditAtFirstCopy).toBe(1);
    const causes = db
      .prepare(
        "select cause from audit_log where entity = 'contact_book' order by id",
      )
      .all();
    expect(causes).toEqual([
      { cause: "book-migration:start" },
      { cause: "book-migration:rewire" },
    ]);
  });

  it("leaves the mirror untouched when a copy fails", async () => {
    const { server, db, mirror, migrateBook } = await setup(10);
    await mirror.tick();
    const rows = contactsOf(db);
    server.failNext({ status: 400 });

    await expect(migrateBook(false)).rejects.toBeTruthy();

    expect(contactsOf(db)).toEqual(rows);
    expect(activeSharedBookId(db)).toBeNull();
  });
});

describe("sync and write after the switch", () => {
  it("reads only the shared book: old cards and cards of other books stay out of the mirror", async () => {
    const { server, db, mirror, migrateBook } = await setup(5);
    await mirror.tick();
    await migrateBook(false);
    const book = activeSharedBookId(db)!;

    server.seed(card(90), "ab1");
    server.seed(card(91), "ab2");
    const inShared = server.seed(card(92), book);
    await mirror.tick();

    const rows = contactsOf(db);
    expect(rows).toHaveLength(6);
    expect(rows.some((r) => r.stalwart_id === inShared)).toBe(true);
    expect(rows.every((r) => r.address_book_id === book)).toBe(true);
  });

  it("drops a contact from the mirror when its card leaves the shared book", async () => {
    const { server, db, client, mirror, migrateBook } = await setup(5);
    await mirror.tick();
    await migrateBook(false);
    await mirror.tick();
    const victim = contactsOf(db)[0]!;

    await client.setContacts({
      update: { [victim.stalwart_id]: { addressBookIds: { ab1: true } } },
    });
    await mirror.tick();

    expect(
      contactsOf(db).some((r) => r.stalwart_id === victim.stalwart_id),
    ).toBe(false);
    expect(server.card(victim.stalwart_id)).toBeDefined();
  });

  it("carries an edit to the shared book and back to the mirror", async () => {
    const { server, db, client, mirror, migrateBook } = await setup(5);
    await mirror.tick();
    await migrateBook(false);
    await mirror.tick();
    const target = contactsOf(db)[0]!;

    await updateContact(client, target.stalwart_id, { first_name: "Edited" });
    await mirror.tick();

    expect(JSON.stringify(server.card(target.stalwart_id))).toContain("Edited");
    expect(
      db
        .prepare("select first_name from contact_refs where id = ?")
        .get(target.id),
    ).toEqual({ first_name: "Edited" });
  });

  it("still reads the whole account before the migration is complete", async () => {
    const { db, mirror } = await setup(4);

    await mirror.tick();

    expect(activeSharedBookId(db)).toBeNull();
    expect(n(db, "select count(*) as n from contact_refs")).toBe(4);
  });
});
