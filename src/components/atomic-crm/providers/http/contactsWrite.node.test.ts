import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  startFakeJmapServer,
  type FakeJmapServer,
} from "../../../../../server/test/fixtures/jmap-server";
import { createHttpDataProvider } from "./dataProvider";
import { startTestServer } from "./testServer.node";

const KEY = "adm-key-provider-test.secret/=";
const BOOK = "ab2";

let jmap: FakeJmapServer;
let server: Awaited<ReturnType<typeof startTestServer>>;
let provider: ReturnType<typeof createHttpDataProvider>;

beforeAll(async () => {
  jmap = await startFakeJmapServer({ adminKey: KEY });
  server = await startTestServer({
    stalwartAdmin: { url: jmap.origin, key: KEY },
  });
  server.seedUser("admin@cosmohpi.com", "super-admin");
  server.logIn();
  server.seedSharedBook(BOOK, "g");
  provider = createHttpDataProvider({
    baseUrl: server.baseUrl,
    fetchImpl: server.fetchImpl,
  });
});
afterAll(async () => {
  await server.close();
  await jmap.close();
});

const cardOf = (stalwartId: string) => JSON.stringify(jmap.card(stalwartId));

describe("Contact write-through through the HTTP data provider", () => {
  it("filters the contact list by tags@cs through the records API", async () => {
    const { data: tagged } = await provider.create("contacts", {
      data: { first_name: "Tagged", tags: [41, 42] },
    });
    await provider.create("contacts", {
      data: { first_name: "Plain", tags: [] },
    });
    const list = (filter: Record<string, unknown>) =>
      provider.getList("contacts", {
        pagination: { page: 1, perPage: 25 },
        sort: { field: "id", order: "ASC" },
        filter,
      });

    const one = await list({ "tags@cs": "{41}" });
    expect(one.data.map((c) => c.id)).toEqual([tagged.id]);
    const both = await list({ "tags@cs": "{41,42}" });
    expect(both.data.map((c) => c.id)).toEqual([tagged.id]);
    const none = await list({ "tags@cs": "{99}" });
    expect(none.data).toEqual([]);
    await expect(list({ "tags@ov": "{41}" })).rejects.toThrow(
      /Not available yet/,
    );
  });

  it("creates a contact in the shared book and returns the mirror row", async () => {
    const { data } = await provider.create("contacts", {
      data: {
        first_name: "Ada",
        last_name: "Lovelace",
        email_jsonb: [{ email: "ada@analytical.example", type: "Work" }],
      },
    });
    expect(data).toMatchObject({
      first_name: "Ada",
      address_book_id: BOOK,
      email_jsonb: [{ email: "ada@analytical.example", type: "Work" }],
    });
    expect(cardOf(data.stalwart_id)).toContain("ada@analytical.example");
  });

  it("sends an edited name and e-mail to Stalwart", async () => {
    const stalwartId = jmap.seed(
      {
        "@type": "Card",
        version: "1.0",
        name: {
          "@type": "Name",
          components: [{ kind: "given", value: "Grace" }],
        },
      },
      BOOK,
    );
    const id = server.seedContact({ firstName: "Grace", stalwartId });
    const before = await provider.getOne("contacts", { id });
    const { data } = await provider.update("contacts", {
      id,
      data: {
        first_name: "Grace Brewster",
        email_jsonb: [{ email: "grace@navy.example", type: "Work" }],
      },
      previousData: before.data,
    });
    expect(data.first_name).toBe("Grace Brewster");
    expect(cardOf(stalwartId)).toContain("Grace Brewster");
    expect(cardOf(stalwartId)).toContain("grace@navy.example");
  });

  it("deletes the card on Stalwart and leaves one audit entry with the snapshot", async () => {
    const stalwartId = jmap.seed(
      {
        "@type": "Card",
        version: "1.0",
        name: {
          "@type": "Name",
          components: [{ kind: "given", value: "Bob" }],
        },
      },
      BOOK,
    );
    const id = server.seedContact({ firstName: "Bob", stalwartId });
    await provider.delete("contacts", { id });

    expect(jmap.card(stalwartId)).toBeUndefined();
    await expect(provider.getOne("contacts", { id })).rejects.toMatchObject({
      status: 404,
    });
    const audit = server.rows(
      "select before_json from audit_log where entity = 'contacts' and action = 'delete' and record_id = ?",
      id,
    );
    expect(audit).toHaveLength(1);
    expect(JSON.parse(audit[0]!.before_json)).toMatchObject({
      stalwart_id: stalwartId,
      first_name: "Bob",
    });
  });

  it("keeps a contact the server says is in use and deletes an unused one", async () => {
    const seed = (name: string) =>
      server.seedContact({
        firstName: name,
        stalwartId: jmap.seed(
          {
            "@type": "Card",
            version: "1.0",
            name: {
              "@type": "Name",
              components: [{ kind: "given", value: name }],
            },
          },
          BOOK,
        ),
      });
    const used = seed("Used");
    const unused = seed("Unused");
    await provider.create("tasks", {
      data: { text: "call", contact_id: used },
    });

    const usedDeleted = await provider.deleteContactIfUnused(used);
    const unusedDeleted = await provider.deleteContactIfUnused(unused);

    expect([usedDeleted, unusedDeleted]).toEqual([false, true]);
    await expect(
      provider.getOne("contacts", { id: used }),
    ).resolves.toBeTruthy();
    await expect(
      provider.getOne("contacts", { id: unused }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("creates and edits a contact whose newsletter switch produces a boolean", async () => {
    const created = await provider.create("contacts", {
      data: { first_name: "Nora", last_name: "News", has_newsletter: true },
    });
    expect(created.data.has_newsletter).toBe(true);

    const updated = await provider.update("contacts", {
      id: created.data.id,
      data: { has_newsletter: false },
      previousData: created.data,
    });
    expect(updated.data.has_newsletter).toBe(false);
  });

  it("reads has_newsletter back as a boolean on every read method", async () => {
    const off = server.seedContact({ firstName: "Off" });
    const on = server.seedContact({ firstName: "On" });
    await provider.update("contacts", {
      id: on,
      data: { has_newsletter: true },
      previousData: {},
    });

    const one = await provider.getOne("contacts", { id: off });
    expect(one.data.has_newsletter).toBe(false);
    const many = await provider.getMany("contacts", { ids: [off, on] });
    expect(many.data.map((c: any) => c.has_newsletter).sort()).toEqual([
      false,
      true,
    ]);
    const { data: listed } = await provider.getList("contacts", {
      pagination: { page: 1, perPage: 50 },
      sort: { field: "id", order: "ASC" },
      filter: {},
    });
    for (const c of listed) {
      expect(typeof c.has_newsletter).toBe("boolean");
    }
  });

  it("merges two contacts: notes move to the winner, the loser is deleted on Stalwart too", async () => {
    const card = (given: string, address: string) => ({
      "@type": "Card",
      version: "1.0",
      name: { "@type": "Name", components: [{ kind: "given", value: given }] },
      emails: { e1: { "@type": "EmailAddress", address } },
    });
    const winnerCard = jmap.seed(card("Linus", "linus@kernel.example"), BOOK);
    const loserCard = jmap.seed(card("Linus", "torvalds@home.example"), BOOK);
    const winnerId = server.seedContact({
      firstName: "Linus",
      email: "linus@kernel.example",
      stalwartId: winnerCard,
    });
    const loserId = server.seedContact({
      firstName: "Linus",
      email: "torvalds@home.example",
      stalwartId: loserCard,
    });
    await provider.create("contact_notes", {
      data: { contact_id: loserId, text: "met in Helsinki" },
    });

    await provider.mergeContacts(loserId, winnerId);

    const { data: notes } = await provider.getManyReference("contact_notes", {
      target: "contact_id",
      id: winnerId,
      pagination: { page: 1, perPage: 10 },
      sort: { field: "id", order: "ASC" },
      filter: {},
    });
    expect(notes.map((n: any) => n.text)).toEqual(["met in Helsinki"]);
    await expect(
      provider.getOne("contacts", { id: loserId }),
    ).rejects.toMatchObject({
      status: 404,
    });
    expect(jmap.card(loserCard)).toBeUndefined();
    expect(cardOf(winnerCard)).toContain("torvalds@home.example");
  });

  it("refuses to merge a contact into itself with the server's 400", async () => {
    const id = server.seedContact({ firstName: "Solo" });

    await expect(provider.mergeContacts(id, id)).rejects.toMatchObject({
      status: 400,
    });
  });

  // Last: the injected faults are not all consumed, and would hit a later test.
  it("shows an error and changes nothing locally when Stalwart is unreachable", async () => {
    const stalwartId = jmap.seed(
      {
        "@type": "Card",
        version: "1.0",
        name: {
          "@type": "Name",
          components: [{ kind: "given", value: "Ada" }],
        },
      },
      BOOK,
    );
    const id = server.seedContact({ firstName: "Ada", stalwartId });
    const before = await provider.getOne("contacts", { id });
    jmap.failNext(...Array.from({ length: 12 }, () => ({ status: 503 })));

    await expect(
      provider.update("contacts", {
        id,
        data: { first_name: "Changed" },
        previousData: before.data,
      }),
    ).rejects.toMatchObject({ status: 502 });

    const after = await provider.getOne("contacts", { id });
    expect(after.data.first_name).toBe("Ada");
    expect(cardOf(stalwartId)).not.toContain("Changed");
  });
});
