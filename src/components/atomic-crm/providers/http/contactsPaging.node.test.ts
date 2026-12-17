import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHttpDataProvider } from "./dataProvider";
import { startTestServer } from "./testServer.node";

let server: Awaited<ReturnType<typeof startTestServer>>;
let provider: ReturnType<typeof createHttpDataProvider>;

beforeAll(async () => {
  server = await startTestServer();
  server.logIn();
  provider = createHttpDataProvider({
    baseUrl: server.baseUrl,
    fetchImpl: server.fetchImpl,
  });
  for (let i = 1; i <= 120; i++) {
    server.seedContact({ firstName: `Person${String(i).padStart(3, "0")}` });
  }
}, 120_000);
afterAll(() => server.close());

describe("contacts list over the HTTP provider", () => {
  it("reports the full total and serves every page of 120 contacts", async () => {
    const seen = new Set<unknown>();
    for (let p = 1; p <= 5; p++) {
      const { data, total } = await provider.getList("contacts", {
        pagination: { page: p, perPage: 25 },
        sort: { field: "first_name", order: "ASC" },
        filter: {},
      });
      expect(total).toBe(120);
      data.forEach((c: any) => seen.add(c.id));
    }
    expect(seen.size).toBe(120);
  });
});
