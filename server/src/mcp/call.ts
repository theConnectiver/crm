// See adr/ADR-020-mcp-server-from-openapi.md
import type { FastifyInstance } from "fastify";
import type { ApiTool } from "./tools.ts";
import { MCP_BRIDGE_HEADER, MCP_BRIDGE_SECRET } from "../oauth/resource.ts";
import { DRY_RUN_HEADER } from "../records/dryRun.ts";

/** Who is calling: the Bearer header is forwarded verbatim, the route decides access. */
export type Caller = { authorization: string; ip: string };

export type RouteResult = {
  status: number;
  ok: boolean;
  /** Parsed JSON body, text for other types, null when empty. */
  data: unknown;
  contentRange?: string;
};

export type RouteCall = {
  method: string;
  url: string;
  query?: Record<string, string>;
  body?: unknown;
  /**
   * Forwarded as the Idempotency-Key header: the approval gate replays a
   * retried Bearer write from storage instead of running it twice.
   */
  idempotencyKey?: string;
  /** Dry run: the route previews the write and commits nothing (records routes only). */
  dryRun?: boolean;
};

/**
 * Run one request on the real route, in process, with the caller's
 * Authorization header: the same code path, guard and rules as the UI.
 */
export async function callRoute(
  app: FastifyInstance,
  caller: Caller,
  call: RouteCall,
): Promise<RouteResult> {
  const search = new URLSearchParams(call.query ?? {}).toString();
  const hasBody = call.body !== undefined;
  const res = await app.inject({
    method: call.method as "GET",
    url: search ? `${call.url}?${search}` : call.url,
    headers: {
      authorization: caller.authorization,
      accept: "application/json",
      [MCP_BRIDGE_HEADER]: MCP_BRIDGE_SECRET,
      ...(call.idempotencyKey !== undefined
        ? { "idempotency-key": call.idempotencyKey }
        : {}),
      ...(call.dryRun ? { [DRY_RUN_HEADER]: "1" } : {}),
      ...(hasBody ? { "content-type": "application/json" } : {}),
    },
    ...(hasBody ? { payload: JSON.stringify(call.body) } : {}),
    remoteAddress: caller.ip,
  });
  const type = String(res.headers["content-type"] ?? "");
  let data: unknown = null;
  if (res.body) {
    if (type.includes("json")) {
      try {
        data = JSON.parse(res.body);
      } catch {
        data = res.body;
      }
    } else data = res.body;
  }
  const range = res.headers["content-range"];
  return {
    status: res.statusCode,
    ok: res.statusCode >= 200 && res.statusCode < 300,
    data,
    ...(typeof range === "string" ? { contentRange: range } : {}),
  };
}

export class ToolInputError extends Error {}

const scalar = (v: unknown): string => {
  if (Array.isArray(v)) return v.map(String).join(",");
  if (v !== null && typeof v === "object") return JSON.stringify(v);
  return String(v);
};

/** Turn tool arguments into the route request. Throws ToolInputError on a bad call. */
export function requestFor(
  tool: ApiTool,
  args: Record<string, unknown>,
): RouteCall {
  const props = (tool.inputSchema["properties"] ?? {}) as Record<
    string,
    unknown
  >;
  const unknown = Object.keys(args).filter((k) => !(k in props));
  if (unknown.length) {
    throw new ToolInputError(
      `Unknown argument(s): ${unknown.join(", ")}. Accepted: ${Object.keys(props).join(", ") || "none"}.`,
    );
  }
  const required = (tool.inputSchema["required"] ?? []) as string[];
  const missing = required.filter(
    (k) => args[k] === undefined || args[k] === null,
  );
  if (missing.length) {
    throw new ToolInputError(
      `Missing required argument(s): ${missing.join(", ")}.`,
    );
  }
  const dryRun = args["dryRun"];
  if (dryRun !== undefined && typeof dryRun !== "boolean") {
    throw new ToolInputError(
      "dryRun must be a boolean: true previews the write without committing it.",
    );
  }
  let url = tool.path;
  for (const [name, value] of Object.entries(tool.fixed)) {
    url = url.replace(`{${name}}`, encodeURIComponent(value));
  }
  for (const name of tool.pathParams) {
    url = url.replace(`{${name}}`, encodeURIComponent(scalar(args[name])));
  }
  const query: Record<string, string> = {};
  if (tool.acceptsFilters && args["filters"] !== undefined) {
    const filters = args["filters"];
    if (
      filters === null ||
      typeof filters !== "object" ||
      Array.isArray(filters)
    ) {
      throw new ToolInputError(
        'filters must be an object like {"status@eq":"hot"}.',
      );
    }
    for (const [k, v] of Object.entries(filters)) query[k] = scalar(v);
  }
  for (const name of tool.queryParams) {
    if (args[name] !== undefined && args[name] !== null)
      query[name] = scalar(args[name]);
  }
  return {
    method: tool.method,
    url,
    query,
    ...(tool.hasBody && args["body"] !== undefined
      ? { body: args["body"] }
      : {}),
    ...(dryRun === true ? { dryRun: true } : {}),
  };
}

export type ToolResult = {
  content: { type: "text"; text: string }[];
  structuredContent: Record<string, unknown>;
  isError?: boolean;
};

const MAX_TEXT = 100_000;

/** Shape a route answer: JSON envelope as structured content, short text beside it. */
export function toToolResult(result: RouteResult): ToolResult {
  const { status, ok, data, contentRange } = result;
  if (!ok) {
    const message =
      data !== null && typeof data === "object" && "message" in data
        ? String((data as { message: unknown }).message)
        : typeof data === "string" && data
          ? data
          : `HTTP ${status}`;
    return {
      isError: true,
      content: [{ type: "text", text: `HTTP ${status}: ${message}` }],
      structuredContent: { status, error: true, message, data },
    };
  }
  if (status === 202) {
    const id =
      data !== null && typeof data === "object" && "pendingActionId" in data
        ? (data as { pendingActionId: unknown }).pendingActionId
        : undefined;
    if (id !== undefined) {
      const text =
        `PENDING USER APPROVAL: this action was NOT executed. It is held as pending action ${String(id)} ` +
        `until the user approves it in the CRM. Do NOT retry or repeat it. ` +
        `Tell the user it awaits their approval; you may check the outcome later with approvals_get (id ${String(id)}).`;
      return {
        content: [{ type: "text", text }],
        structuredContent: {
          status,
          pendingApproval: true,
          pendingActionId: id,
          message: text,
          data,
        },
      };
    }
  }
  const structuredContent: Record<string, unknown> = { status, data };
  if (contentRange) structuredContent["contentRange"] = contentRange;
  const isDryRun =
    data !== null &&
    typeof data === "object" &&
    !Array.isArray(data) &&
    (data as Record<string, unknown>)["dryRun"] === true;
  const head = isDryRun
    ? `DRY RUN (HTTP ${status}): preview only, nothing was committed.`
    : Array.isArray(data)
      ? `HTTP ${status}: ${data.length} item(s)${contentRange ? `, range ${contentRange}` : ""}.`
      : `HTTP ${status}.`;
  const json =
    data === null ? "" : typeof data === "string" ? data : JSON.stringify(data);
  const body =
    json.length > MAX_TEXT
      ? `${json.slice(0, MAX_TEXT)}... [truncated, use structuredContent or narrower filters]`
      : json;
  return {
    content: [{ type: "text", text: body ? `${head}\n${body}` : head }],
    structuredContent,
  };
}

export const errorResult = (message: string): ToolResult => ({
  isError: true,
  content: [{ type: "text", text: message }],
  structuredContent: { error: true, message },
});
