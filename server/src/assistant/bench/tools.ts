import type { FastifyInstance } from "fastify";
import { findSensitive } from "../../approvals/sensitive.ts";
import { BUSINESS_TOOLS } from "../../mcp/business.ts";
import { apiToolsOf } from "../../mcp/server.ts";
import type { IsHeld } from "./runner.ts";
import type { BenchTool } from "./types.ts";

/** The tools a read/write assistant is offered, taken from the real MCP generator. */
export const BENCH_TOOL_NAMES = [
  "search_everything",
  "contacts_list",
  "companies_list",
  "contacts_get",
  "contacts_timeline_get",
  "deals_get",
  "contact_notes_create",
  "tasks_create",
  "tasks_delete",
  "contacts_delete",
  "contacts_merge",
];

const fastifySpelling = (path: string) => path.replace(/\{(\w+)\}/g, ":$1");

export function benchTools(app: FastifyInstance): {
  tools: BenchTool[];
  isHeld: IsHeld;
} {
  const all = apiToolsOf(app);
  const tools = BENCH_TOOL_NAMES.map((name) => {
    const t =
      all.find((x) => x.name === name) ??
      BUSINESS_TOOLS.find((x) => x.name === name);
    if (!t) throw new Error(`bench tool ${name} is not an MCP tool`);
    return t;
  });
  const isHeld: IsHeld = (name, args) => {
    const t = tools.find((x) => x.name === name);
    // Business tools compose reads and never hit a sensitive route.
    if (!t || !("method" in t)) return false;
    return !!findSensitive(t.method, fastifySpelling(t.path), args["body"]);
  };
  return {
    tools: tools.map(({ name, description, inputSchema }) => ({
      name,
      description,
      inputSchema,
    })),
    isHeld,
  };
}
