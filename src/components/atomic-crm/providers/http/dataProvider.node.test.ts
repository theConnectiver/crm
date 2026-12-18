import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHttpDataProvider } from "./dataProvider";
import { MAX_ATTACHMENT_BYTES, startTestServer } from "./testServer.node";

let server: Awaited<ReturnType<typeof startTestServer>>;
let provider: ReturnType<typeof createHttpDataProvider>;

beforeAll(async () => {
  server = await startTestServer();
  server.logIn();
  provider = createHttpDataProvider({
    baseUrl: server.baseUrl,
    fetchImpl: server.fetchImpl,
  });
});
afterAll(() => server.close());

const page = (perPage = 25, p = 1) => ({ page: p, perPage });

describe("HTTP data provider against the records API", () => {
  it("creates, reads, updates and deletes a record", async () => {
    const { data: created } = await provider.create("companies", {
      data: { name: "Acme", city: "Paris", id: 999 },
    });
    expect(created).toMatchObject({ name: "Acme", city: "Paris" });
    expect(created.id).not.toBe(999);

    const { data: one } = await provider.getOne("companies", {
      id: created.id,
    });
    expect(one.name).toBe("Acme");

    // Unchanged read-only columns are not resent, so a full-record update works.
    const { data: updated } = await provider.update("companies", {
      id: created.id,
      data: { ...one, city: "Lyon" },
      previousData: one,
    });
    expect(updated.city).toBe("Lyon");

    const { data: removed } = await provider.delete("companies", {
      id: created.id,
    });
    expect(removed.id).toBe(created.id);
    await expect(
      provider.getOne("companies", { id: created.id }),
    ).rejects.toMatchObject({ status: 404 });
  });

  describe("update requests", () => {
    // A provider whose fetch records the methods it sends, over the same server.
    const patches: string[] = [];
    const recording = () =>
      createHttpDataProvider({
        baseUrl: server.baseUrl,
        fetchImpl: ((input: unknown, init?: { method?: string }) => {
          if (init?.method === "PATCH") patches.push(String(input));
          return server.fetchImpl(input as never, init as never);
        }) as typeof server.fetchImpl,
      });

    it("sends no request and returns the record when nothing changed", async () => {
      patches.length = 0;
      const recorded = recording();
      const { data: made } = await provider.create("companies", {
        data: { name: "Unchanged", city: "Paris" },
      });
      const { data: one } = await provider.getOne("companies", { id: made.id });

      const { data } = await recorded.update("companies", {
        id: made.id,
        data: { ...one },
        previousData: one,
      });

      expect(patches).toEqual([]);
      expect(data).toEqual(one);
    });

    it("sends the field when it is cleared to null", async () => {
      patches.length = 0;
      const recorded = recording();
      const { data: made } = await provider.create("companies", {
        data: { name: "Cleared", city: "Paris" },
      });
      const { data: one } = await provider.getOne("companies", { id: made.id });

      const { data } = await recorded.update("companies", {
        id: made.id,
        data: { ...one, city: null },
        previousData: one,
      });

      expect(patches).toHaveLength(1);
      expect(data.city).toBeNull();
    });

    it("sends the request when there is no previous record to compare", async () => {
      patches.length = 0;
      const recorded = recording();
      const { data: made } = await provider.create("companies", {
        data: { name: "No previous", city: "Paris" },
      });

      const { data } = await recorded.update("companies", {
        id: made.id,
        data: { city: "Nice" },
        previousData: undefined as never,
      });

      expect(patches).toHaveLength(1);
      expect(data.city).toBe("Nice");
    });
  });

  it("pages and sorts a list and reads the total from Content-Range", async () => {
    for (const name of ["Delta", "Alpha", "Charlie", "Bravo", "Echo"]) {
      await provider.create("tags", { data: { name, color: "red" } });
    }
    const first = await provider.getList("tags", {
      pagination: page(2, 1),
      sort: { field: "name", order: "ASC" },
      filter: {},
    });
    expect(first.total).toBe(5);
    expect(first.data.map((t: any) => t.name)).toEqual(["Alpha", "Bravo"]);

    const last = await provider.getList("tags", {
      pagination: page(2, 3),
      sort: { field: "name", order: "DESC" },
      filter: {},
    });
    expect(last.data.map((t: any) => t.name)).toEqual(["Alpha"]);
  });

  it("maps ra-core filters to field@op", async () => {
    const all = await provider.getList("tags", {
      pagination: page(),
      sort: { field: "id", order: "ASC" },
      filter: {},
    });
    const [a, b, c] = all.data as any[];

    const byIds = await provider.getList("tags", {
      pagination: page(),
      sort: { field: "id", order: "ASC" },
      filter: { id: [a.id, b.id] },
    });
    expect(byIds.data.map((t: any) => t.id)).toEqual([a.id, b.id]);

    const notC = await provider.getList("tags", {
      pagination: page(),
      sort: { field: "id", order: "ASC" },
      filter: { "id@neq": c.id, "name@ilike": "%a%" },
    });
    expect(notC.data.every((t: any) => t.id !== c.id)).toBe(true);
    expect(notC.data.length).toBeGreaterThan(0);

    const many = await provider.getMany("tags", { ids: [a.id, c.id] });
    expect(many.data.map((t: any) => t.id).sort()).toEqual([a.id, c.id].sort());
  });

  it("passes q to the server, which searches several columns", async () => {
    await provider.create("companies", {
      data: { name: "Zebra Corp", city: "Nantes" },
    });
    await provider.create("companies", {
      data: { name: "Other", city: "Zebraville" },
    });
    await provider.create("companies", {
      data: { name: "Unrelated", city: "Lille" },
    });
    const { data, total } = await provider.getList("companies", {
      pagination: page(),
      sort: { field: "name", order: "ASC" },
      filter: { q: "zebra" },
    });
    expect(data.map((c: any) => c.name)).toEqual(["Other", "Zebra Corp"]);
    expect(total).toBe(2);
  });

  it("lists children of a parent with getManyReference", async () => {
    const { data: company } = await provider.create("companies", {
      data: { name: "Parent" },
    });
    await provider.create("deals", {
      data: { name: "D1", stage: "new", company_id: company.id },
    });
    await provider.create("deals", { data: { name: "D2", stage: "new" } });
    const { data, total } = await provider.getManyReference("deals", {
      target: "company_id",
      id: company.id,
      pagination: page(),
      sort: { field: "id", order: "ASC" },
      filter: {},
    });
    expect(total).toBe(1);
    expect(data[0].name).toBe("D1");
  });

  it("updates and deletes many records", async () => {
    const ids: number[] = [];
    for (const name of ["m1", "m2"]) {
      const { data } = await provider.create("tags", {
        data: { name, color: "red" },
      });
      ids.push(data.id as number);
    }
    await provider.updateMany("tags", { ids, data: { color: "blue" } });
    const { data } = await provider.getMany("tags", { ids });
    expect(data.map((t: any) => t.color)).toEqual(["blue", "blue"]);
    await provider.deleteMany("tags", { ids });
    expect((await provider.getMany("tags", { ids })).data).toEqual([]);
  });

  it("surfaces API errors with their status", async () => {
    await expect(
      provider.create("tags", { data: { name: "no color" } }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("serves the activity log and global search", async () => {
    const { data: company } = await provider.create("companies", {
      data: { name: "Searchable Inc" },
    });
    const activity = await provider.getList("activity_log", {
      pagination: page(10),
      sort: { field: "date", order: "DESC" },
      filter: { company_id: company.id },
    });
    expect(activity.data[0]).toMatchObject({ company_id: company.id });

    const results = await provider.globalSearch(
      "searchable",
      ["companies"],
      10,
    );
    expect(results.map((r) => r.title)).toContain("Searchable Inc");
  });

  it("re-indexes a stage when a deal is unarchived", async () => {
    const make = async (name: string, index: number, archived?: string) =>
      (
        await provider.create("deals", {
          data: {
            name,
            stage: "unarchive-stage",
            index,
            archived_at: archived ?? null,
          },
        })
      ).data;
    const first = await make("first", 0);
    const archived = await make("archived", 1, "2026-01-01T00:00:00Z");
    await provider.unarchiveDeal(archived as any);
    const { data } = await provider.getList("deals", {
      pagination: page(),
      sort: { field: "index", order: "ASC" },
      filter: { stage: "unarchive-stage" },
    });
    expect(data.map((d: any) => [d.name, d.index, d.archived_at])).toEqual([
      ["archived", 0, null],
      ["first", 1, null],
    ]);
    expect(first.id).toBeDefined();
  });

  it("reads an empty configuration until the settings entity exists", async () => {
    expect(await provider.getConfiguration()).toEqual({});
  });

  describe("legacy resources of the old backend", () => {
    const spied = () => {
      const urls: string[] = [];
      const spy = createHttpDataProvider({
        baseUrl: server.baseUrl,
        fetchImpl: ((input: any, init?: any) => {
          urls.push(String(input));
          return server.fetchImpl(input, init);
        }) as typeof server.fetchImpl,
      });
      return { spy, urls };
    };

    it("lists the users as sales, named by e-mail, for the owner picker", async () => {
      const { spy, urls } = spied();
      const { data, total } = await spy.getList("sales", {
        pagination: page(10),
        sort: { field: "last_name", order: "ASC" },
        filter: { "disabled@neq": true },
      });
      expect(data.map((u: any) => u.email)).toContain("admin@cosmohpi.com");
      expect(data[0]).toMatchObject({
        first_name: data[0].email,
        last_name: "",
        disabled: false,
      });
      expect(total).toBe(data.length);
      expect(urls.some((u) => u.includes("/api/sales"))).toBe(false);
    });

    it("reads one sale and several sales from the users", async () => {
      const { data: users } = await provider.getList("users", {
        pagination: page(),
        sort: { field: "id", order: "ASC" },
        filter: {},
      });
      const { data: one } = await provider.getOne("sales", { id: users[0].id });
      expect(one.email).toBe(users[0].email);
      const { data: many } = await provider.getMany("sales", {
        ids: users.map((u: any) => u.id),
      });
      expect(many.map((u: any) => u.email).sort()).toEqual(
        users.map((u: any) => u.email).sort(),
      );
      const { data: byEmail } = await provider.getMany("sales", {
        ids: ["admin@cosmohpi.com"],
      });
      expect(byEmail.map((u: any) => u.email)).toEqual(["admin@cosmohpi.com"]);
    });

    it("reads the signed-in user as a sale by e-mail, the identity id", async () => {
      const { data } = await provider.getOne("sales", {
        id: "admin@cosmohpi.com",
      });
      expect(data).toMatchObject({ email: "admin@cosmohpi.com" });
      await expect(
        provider.getOne("sales", { id: "nobody@example.test" }),
      ).rejects.toMatchObject({ status: 404 });
    });

    it("serves the configuration record without calling the server", async () => {
      const { spy, urls } = spied();
      const { data } = await spy.getOne("configuration", { id: 1 });
      expect(data).toMatchObject({ id: 1, config: {} });
      await expect(
        spy.update("configuration", { id: 1, data: {}, previousData: {} }),
      ).rejects.toMatchObject({ status: 501 });
      await spy.getConfiguration();
      expect(urls.filter((u) => u.includes("/api/configuration"))).toEqual([]);
    });
  });

  it("refuses what depends on future parcels with a clear error", async () => {
    await expect(
      provider.getList("tags", {
        pagination: page(),
        sort: { field: "id", order: "ASC" },
        filter: { "@or": { "name@ilike": "x" } },
      }),
    ).rejects.toThrow(/Not available yet/);
    await expect(provider.isInitialized()).rejects.toThrow(/Not available yet/);
  });

  it("rejects unauthenticated requests with 401", async () => {
    const anonymous = createHttpDataProvider({ baseUrl: server.baseUrl });
    await expect(
      anonymous.getOne("companies", { id: 1 }),
    ).rejects.toMatchObject({ status: 401 });
    // Ported from the former provider test: an expired session rejects with
    // the HTTP status so the auth provider can log the user out.
    await expect(
      anonymous.globalSearch("acme", ["companies"], 10),
    ).rejects.toMatchObject({ status: 401 });
  });
});

describe("HTTP data provider attachments", () => {
  it("uploads a picked file with the note and serves the same bytes back", async () => {
    const bytes = new Uint8Array([0, 1, 2, 253, 254, 255, 10, 13]);
    const rawFile = new File([bytes], "../evidence.pdf", {
      type: "application/pdf",
    });
    const contactId = server.seedContact();
    const { data: note } = await provider.create("contact_notes", {
      data: {
        contact_id: contactId,
        text: "with file",
        attachments: [{ rawFile, src: "blob:x", title: "evidence.pdf" }],
      },
    });
    const [stored] = note.attachments;
    expect(stored.rawFile).toBeUndefined();
    expect(stored.src).toMatch(/^\/api\/attachments\/[0-9a-f]{32}$/);
    expect(stored.type).toBe("application/pdf");
    const res = await server.fetchImpl(`${server.baseUrl}${stored.src}`);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(bytes);
  });

  it("reports a file over the size limit as 413", async () => {
    const rawFile = new File(
      [new Uint8Array(MAX_ATTACHMENT_BYTES + 1)],
      "big.bin",
    );
    await expect(
      provider.create("companies", {
        data: { name: "Big", logo: { rawFile } },
      }),
    ).rejects.toMatchObject({ status: 413 });
  });
});

describe("HTTP data provider note author", () => {
  it("returns the author e-mail of a note created without owner_id", async () => {
    const contactId = server.seedContact();
    const { data: created } = await provider.create("contact_notes", {
      data: { contact_id: contactId, text: "who wrote this" },
    });

    const { data: listed } = await provider.getList("contact_notes", {
      filter: { contact_id: contactId },
      pagination: { page: 1, perPage: 10 },
      sort: { field: "id", order: "ASC" },
    });
    const { data: one } = await provider.getOne("contact_notes", {
      id: created.id,
    });

    expect(listed[0].owner_email).toEqual(expect.stringContaining("@"));
    expect(one.owner_email).toBe(listed[0].owner_email);
    expect(one.owner_id).toBe(listed[0].owner_id);
  });
});
