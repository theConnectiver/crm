import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHttpDataProvider } from "./dataProvider";
import { startTestServer } from "./testServer.node";

let server: Awaited<ReturnType<typeof startTestServer>>;
let provider: ReturnType<typeof createHttpDataProvider>;
let ada: number;

beforeAll(async () => {
  server = await startTestServer();
  server.seedUser("admin@cosmohpi.com", "super-admin");
  server.logIn();
  provider = createHttpDataProvider({
    baseUrl: server.baseUrl,
    fetchImpl: server.fetchImpl,
  });
  ada = server.seedContact({
    firstName: "Ada",
    lastName: "Lovelace",
    email: "ada@analytical.example",
  });
  server.seedContact({
    firstName: "Grace",
    lastName: "Hopper",
    email: "grace@navy.example",
  });
});
afterAll(() => server.close());

const page = { pagination: { page: 1, perPage: 25 } };
const search = async (q: string) =>
  (
    await provider.getList("contacts", {
      ...page,
      sort: { field: "last_name", order: "ASC" },
      filter: { q },
    })
  ).data.map((c: { last_name: string }) => c.last_name);

describe("Contacts module through the HTTP data provider", () => {
  it("finds a contact by name", async () => {
    expect(await search("lovelace")).toEqual(["Lovelace"]);
  });

  it("finds a contact by email", async () => {
    expect(await search("navy.example")).toEqual(["Hopper"]);
  });

  it("returns nothing when no name or email matches", async () => {
    expect(await search("nobody")).toEqual([]);
  });

  it("shows in the CRM contact the organization set from the module", async () => {
    const { data: org } = await provider.create("organizations", {
      data: { name: "Analytical Engines" },
    });
    const before = await provider.getOne("contacts", { id: ada });
    await provider.update("contacts", {
      id: ada,
      data: { organization_id: org.id },
      previousData: before.data,
    });
    const crmView = await provider.getOne("contacts", { id: ada });
    expect(crmView.data).toMatchObject({
      organization_name: "Analytical Engines",
      is_draft: 0,
    });
  });
});
