import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { apiToolsOf } from "../src/mcp/server.ts";
import { makeCalendarApp } from "./calendar-helpers.ts";

type Ctx = Awaited<ReturnType<typeof makeCalendarApp>>;
let ctx: Ctx | undefined;
afterEach(async () => {
  await ctx?.close();
  ctx = undefined;
});

it("builds the MCP tools when the server also serves the front (STATIC_DIR set, as in the image)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "crm-static-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>crm</title>");
  ctx = await makeCalendarApp({ env: { STATIC_DIR: dir } });
  const tools = apiToolsOf(ctx.app);
  expect(tools.length).toBeGreaterThan(0);
  expect(tools.map((t) => t.name)).toContain("contacts_list");
});
