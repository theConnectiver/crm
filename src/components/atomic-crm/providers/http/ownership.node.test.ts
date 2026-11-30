import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHttpDataProvider } from "./dataProvider";
import { startTestServer } from "./testServer.node";

let server: Awaited<ReturnType<typeof startTestServer>>;
let provider: ReturnType<typeof createHttpDataProvider>;
let me: number;
let colleague: number;

beforeAll(async () => {
  server = await startTestServer();
  me = server.seedUser("admin@cosmohpi.com", "super-admin");
  colleague = server.seedUser("colleague@example.test");
  server.logIn();
  provider = createHttpDataProvider({
    baseUrl: server.baseUrl,
    fetchImpl: server.fetchImpl,
  });
});
afterAll(() => server.close());

const page = { page: 1, perPage: 25 };

describe("ownership through the HTTP data provider", () => {
  it("defaults the owner of a new record to the current user", async () => {
    const { data } = await provider.create("companies", {
      data: { name: "Mine" },
    });
    expect(data.owner_id).toBe(me);
  });

  it("keeps an owner picked in the form and lists users for the picker", async () => {
    const { data } = await provider.create("companies", {
      data: { name: "Theirs", owner_id: colleague },
    });
    expect(data.owner_id).toBe(colleague);
    const { data: users } = await provider.getList("users", {
      pagination: page,
      sort: { field: "email", order: "ASC" },
      filter: {},
    });
    expect(users.map((u: { email: string }) => u.email)).toEqual([
      "admin@cosmohpi.com",
      "colleague@example.test",
    ]);
  });

  it("lists everything by default, shows the owner, and narrows on the owner filter", async () => {
    const all = await provider.getList("companies", {
      pagination: page,
      filter: {},
    });
    expect(all.total).toBe(2);
    expect(
      all.data.map((c: { owner_email: string }) => c.owner_email).sort(),
    ).toEqual(["admin@cosmohpi.com", "colleague@example.test"]);
    const theirs = await provider.getList("companies", {
      pagination: page,
      filter: { owner_id: colleague },
    });
    expect(theirs.data.map((c: { name: string }) => c.name)).toEqual([
      "Theirs",
    ]);
  });

  it("flags a contact without organization as a draft and lets the form attach one", async () => {
    const contactId = server.seedContact();
    const { data: org } = await provider.create("organizations", {
      data: { name: "Initech" },
    });
    const before = await provider.getOne("contacts", { id: contactId });
    expect(before.data).toMatchObject({ is_draft: 1, organization_name: null });
    await provider.update("contacts", {
      id: contactId,
      data: { organization_id: org.id },
      previousData: before.data,
    });
    const after = await provider.getOne("contacts", { id: contactId });
    expect(after.data).toMatchObject({
      is_draft: 0,
      organization_name: "Initech",
    });
  });
});
