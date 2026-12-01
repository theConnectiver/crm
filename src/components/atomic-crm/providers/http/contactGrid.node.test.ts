import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  startFakeJmapServer,
  type FakeJmapServer,
} from "../../../../../server/test/fixtures/jmap-server";
import { createContactViewsApi } from "../../contacts/contactViewsApi";
import { createHttpClient } from "./httpClient";
import { createHttpDataProvider } from "./dataProvider";
import { startTestServer } from "./testServer.node";

const KEY = "adm-key-grid-test.secret/=";
const BOOK = "ab2";

let jmap: FakeJmapServer;
let server: Awaited<ReturnType<typeof startTestServer>>;
let provider: ReturnType<typeof createHttpDataProvider>;
let views: ReturnType<typeof createContactViewsApi>;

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
  views = createContactViewsApi(
    createHttpClient({ baseUrl: server.baseUrl, fetchImpl: server.fetchImpl }),
  );
});
afterAll(async () => {
  await server.close();
  await jmap.close();
});

describe("Contact grid against the real server", () => {
  it("keeps a cell edited in place: a new read of the list returns the new value", async () => {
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
    const { data: before } = await provider.getOne("contacts", { id });

    // What EditableCell sends: one field, through the data provider.
    await provider.update("contacts", {
      id,
      data: { title: "Rear Admiral" },
      previousData: before,
    });

    const { data } = await provider.getList("contacts", {
      filter: {},
      pagination: { page: 1, perPage: 25 },
      sort: { field: "id", order: "ASC" },
    });
    expect(data.find((contact) => contact.id === id)?.title).toBe(
      "Rear Admiral",
    );
  });

  it("saves, lists and deletes a view of the contact grid", async () => {
    const state = {
      filters: { q: "grace", "owner_id@eq": 1 },
      sort: { field: "last_seen", order: "DESC" as const },
      columns: ["name" as const, "title" as const, "owner" as const],
    };

    const created = await views.create("Mine", state);
    const listed = await views.list();
    expect(listed).toContainEqual(
      expect.objectContaining({
        id: created.id,
        name: "Mine",
        sort: "last_seen:DESC",
        columns: ["name", "title", "owner"],
        filters: { q: "grace", "owner_id@eq": "1" },
      }),
    );

    await views.remove(created.id);
    expect((await views.list()).map((view) => view.id)).not.toContain(
      created.id,
    );
  });
});
