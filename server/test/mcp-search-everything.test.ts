import { afterEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { BUSINESS_TOOLS } from "../src/mcp/business.ts";
import type { ToolResult } from "../src/mcp/call.ts";
import type { Db } from "../src/db/open.ts";
import { makeBareApp } from "./helpers.ts";

// AI-4: search_everything also finds quotes, sequences and tags, and never
// returns a record the caller may not read (own sequences, scopes, role grants).

const searchEverything = BUSINESS_TOOLS.find(
  (t) => t.name === "search_everything",
)!;

type Row = { resource: string; record_id: number; title: string | null };

let current: { app: FastifyInstance; db: Db } | undefined;
afterEach(async () => {
  await current?.app.close();
  current?.db.close();
  current = undefined;
});

async function setup() {
  const { app, db } = await makeBareApp(
    {},
    { requestsPerMinute: 100_000, authFailuresPerMinute: 100_000 },
  );
  current = { app, db };
  const addUser = (n: string, role: "user" | "super-admin") => {
    const email = `${n}@example.test`;
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, ?, 0)",
    ).run(`acc-${n}`, email, role);
    const id = Number(
      (
        db.prepare("select id from users where email = ?").get(email) as {
          id: number;
        }
      ).id,
    );
    return { id, email };
  };
  const a = addUser("a", "user");
  const b = addUser("b", "user");
  const root = addUser("root", "super-admin");
  await app.ready();

  // The credential real MCP clients use: an OAuth access token of the user.
  const tokenFor = (userId: number, scopes: string[]): string => {
    const clientId = app.oauth.registerClient({
      clientName: "search-test",
      redirectUris: ["https://client.example/cb"],
    })!.clientId;
    const verifier = "v".repeat(50);
    const code = app.oauth.createGrantWithCode({
      userId,
      clientId,
      scopes: scopes as never,
      resource: null,
      codeChallenge: createHash("sha256").update(verifier).digest("base64url"),
      redirectUri: "https://client.example/cb",
      actor: "test",
    });
    const set = app.oauth.exchangeCode({
      code,
      clientId,
      redirectUri: "https://client.example/cb",
      codeVerifier: verifier,
    });
    if (typeof set === "string") throw new Error(set);
    return set.accessToken;
  };

  const run = (token: string, query: string) =>
    searchEverything.run(
      app,
      { authorization: `Bearer ${token}`, ip: "127.0.0.1" },
      { query },
    );
  const recordsOf = (result: ToolResult): Row[] => {
    const data = result.structuredContent["data"] as { records: Row[] };
    return data.records;
  };

  const dealId = Number(
    db
      .prepare("insert into deals (name, stage) values ('Acme Deal', 'lead')")
      .run().lastInsertRowid,
  );
  const quoteId = Number(
    db
      .prepare(
        "insert into quotes (deal_id, number, status, issued_on, notes, created_at) values (?, 'DEV-2026-0042', 'sent', '2026-12-01', 'Acompte due', 1767225600000)",
      )
      .run(dealId).lastInsertRowid,
  );
  const seqA = Number(
    db
      .prepare(
        "insert into sequences (owner_id, name, created_at) values (?, 'Relance Acme', 1767225600000)",
      )
      .run(a.id).lastInsertRowid,
  );
  const seqB = Number(
    db
      .prepare(
        "insert into sequences (owner_id, name, created_at) values (?, 'Zigzag Secret', 1767225600000)",
      )
      .run(b.id).lastInsertRowid,
  );
  const tagId = Number(
    db.prepare("insert into tags (name, color) values ('VIP', '#ff0000')").run()
      .lastInsertRowid,
  );

  return {
    app,
    db,
    a,
    b,
    root,
    tokenFor,
    run,
    recordsOf,
    quoteId,
    seqA,
    seqB,
    tagId,
  };
}

const FULL_READ = [
  "contacts:read",
  "companies:read",
  "deals:read",
  "tasks:read",
  "tags:read",
];

describe("search_everything finds quotes, sequences and tags", () => {
  it("returns a matching quote, sequence and tag for an OAuth caller", async () => {
    const t = await setup();
    const token = t.tokenFor(t.a.id, FULL_READ);

    const quote = t.recordsOf(await t.run(token, "acompte"));
    expect(quote).toContainEqual(
      expect.objectContaining({ resource: "quotes", record_id: t.quoteId }),
    );
    const byNumber = t.recordsOf(await t.run(token, "dev 2026 0042"));
    expect(byNumber).toContainEqual(
      expect.objectContaining({ resource: "quotes", record_id: t.quoteId }),
    );
    const sequence = t.recordsOf(await t.run(token, "relance"));
    expect(sequence).toContainEqual(
      expect.objectContaining({ resource: "sequences", record_id: t.seqA }),
    );
    const tag = t.recordsOf(await t.run(token, "vip"));
    expect(tag).toContainEqual(
      expect.objectContaining({ resource: "tags", record_id: t.tagId }),
    );
  });

  it("does not return another user's sequence", async () => {
    const t = await setup();
    const token = t.tokenFor(t.a.id, FULL_READ);

    const secret = t.recordsOf(await t.run(token, "zigzag"));
    expect(secret.filter((r) => r.resource === "sequences")).toEqual([]);
    const relance = t.recordsOf(await t.run(token, "relance"));
    expect(
      relance.filter((r) => r.resource === "sequences").map((r) => r.record_id),
    ).toEqual([t.seqA]);
  });

  it("lets the super-admin see every sequence", async () => {
    const t = await setup();
    const token = t.tokenFor(t.root.id, ["contacts:read", "tasks:read"]);
    const hit = t.recordsOf(await t.run(token, "zigzag"));
    expect(hit).toContainEqual(
      expect.objectContaining({ resource: "sequences", record_id: t.seqB }),
    );
  });

  it("hides quotes and tags when the token lacks their scope", async () => {
    const t = await setup();
    const token = t.tokenFor(t.a.id, ["contacts:read", "tasks:read"]);

    const quote = t.recordsOf(await t.run(token, "acompte"));
    expect(quote.filter((r) => r.resource === "quotes")).toEqual([]);
    const tag = t.recordsOf(await t.run(token, "vip"));
    expect(tag.filter((r) => r.resource === "tags")).toEqual([]);
    // tasks:read still shows the caller's own sequence.
    const sequence = t.recordsOf(await t.run(token, "relance"));
    expect(sequence).toContainEqual(
      expect.objectContaining({ resource: "sequences", record_id: t.seqA }),
    );
  });

  it("hides tags when the role refuses them, even with the scope granted", async () => {
    const t = await setup();
    const roleId = Number(
      t.db
        .prepare(
          "insert into roles (name, permissions, created_at) values ('no-tags', ?, 0)",
        )
        .run(
          JSON.stringify({
            contacts: { read: "all" },
            companies: { read: "all" },
            deals: { read: "all" },
            tasks: { read: "all" },
          }),
        ).lastInsertRowid,
    );
    t.db
      .prepare("update users set role_id = ? where id = ?")
      .run(roleId, t.a.id);
    const token = t.tokenFor(t.a.id, FULL_READ);

    const tag = t.recordsOf(await t.run(token, "vip"));
    expect(tag.filter((r) => r.resource === "tags")).toEqual([]);
    // The role still reads deals, so quotes come back.
    const quote = t.recordsOf(await t.run(token, "acompte"));
    expect(quote).toContainEqual(
      expect.objectContaining({ resource: "quotes", record_id: t.quoteId }),
    );
  });

  it("gives a Sluice API token no quotes or sequences, like their own routes", async () => {
    const t = await setup();
    const { token } = t.app.tokens.create("search-test", "read");

    const quote = t.recordsOf(await t.run(token, "acompte"));
    expect(quote.filter((r) => r.resource === "quotes")).toEqual([]);
    const sequence = t.recordsOf(await t.run(token, "relance"));
    expect(sequence.filter((r) => r.resource === "sequences")).toEqual([]);
    // Tags stay visible to a token, as every other record kind already is.
    const tag = t.recordsOf(await t.run(token, "vip"));
    expect(tag).toContainEqual(
      expect.objectContaining({ resource: "tags", record_id: t.tagId }),
    );
  });
});
