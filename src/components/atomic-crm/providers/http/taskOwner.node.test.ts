import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHttpDataProvider } from "./dataProvider";
import { startTestServer } from "./testServer.node";

let server: Awaited<ReturnType<typeof startTestServer>>;
let provider: ReturnType<typeof createHttpDataProvider>;
let me: number;
let colleague: number;
let contact: number;

beforeAll(async () => {
  server = await startTestServer();
  me = server.seedUser("admin@cosmohpi.com", "super-admin");
  colleague = server.seedUser("colleague@example.test");
  server.logIn();
  contact = server.seedContact({ firstName: "Ada", lastName: "Lovelace" });
  provider = createHttpDataProvider({
    baseUrl: server.baseUrl,
    fetchImpl: server.fetchImpl,
  });
});
afterAll(() => server.close());

const page = { page: 1, perPage: 25 };

describe("tasks and notes written by the screens, through the HTTP provider", () => {
  it("gives a task created without sales_id to the current user, and filters on owner_id", async () => {
    await provider.create("tasks", {
      data: { contact_id: contact, text: "Mine", type: "none" },
    });
    await provider.create("tasks", {
      data: { contact_id: contact, text: "Theirs", owner_id: colleague },
    });

    const mine = await provider.getList("tasks", {
      pagination: page,
      filter: { owner_id: me },
    });
    expect(mine.data.map((t) => t.text)).toEqual(["Mine"]);
    const all = await provider.getList("tasks", {
      pagination: page,
      filter: {},
    });
    expect(all.data.map((t) => t.text).sort()).toEqual(["Mine", "Theirs"]);
  });

  it("accepts a note created without sales_id", async () => {
    const { data } = await provider.create("contact_notes", {
      data: { contact_id: contact, text: "Called back" },
    });
    expect(data.text).toBe("Called back");
  });
});
