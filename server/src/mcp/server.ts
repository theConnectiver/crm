// See adr/ADR-020-mcp-server-from-openapi.md
import type { FastifyInstance } from "fastify";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  ListResourceTemplatesRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  McpError,
  ErrorCode,
  ReadResourceRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { BUSINESS_TOOLS } from "./business.ts";
import {
  ToolInputError,
  callRoute,
  errorResult,
  requestFor,
  toToolResult,
  type Caller,
} from "./call.ts";
import { buildApiTools, type ApiTool } from "./tools.ts";

export const MCP_INSTRUCTIONS = [
  "This is the CRM of the user, exposed as tools. Every tool runs with the caller's own rights.",
  "Find records first (search_everything, or <entity>_list with filters), then read (<entity>_get, contact_overview), then write.",
  "Ids are integers; never invent one. Dates are ISO 8601 in UTC.",
  "Tools marked destructive (delete, merge, send mail, answer an invitation, admin writes) act for real: confirm with the user before calling them unless they asked for exactly that.",
  "The record write tools (create, update, delete) accept dryRun: true: the same validation and permission checks run and the preview (before/after) is returned, but nothing is committed — no write, no audit entry, no approval request, no mail.",
  "A tool error carries the HTTP status and message: 400/422 mean fix the arguments, 401 means the credential is missing or expired, 403 means the credential lacks the right (do not retry), 404 means the id does not exist.",
  "wait_for_events long-polls for new events (mail received, records created or updated, approvals resolved): call it with the previous nextCursor as cursor and call it again when it answers.",
  "Composite tools (log_call, move_deal_stage, log_note, quote_draft) do a whole business action in one call. Pass idempotency_key on a write to make a retry safe: the same key with the same arguments changes nothing.",
].join(" ");

const tools = new WeakMap<FastifyInstance, ApiTool[]>();

/** The API tools of this app, built once from its OpenAPI document (needs a ready app). */
export function apiToolsOf(app: FastifyInstance): ApiTool[] {
  let built = tools.get(app);
  if (!built) {
    built = buildApiTools(app.swagger() as Record<string, unknown>);
    tools.set(app, built);
  }
  return built;
}

const RESOURCES = [
  { entity: "contacts", label: "Contact" },
  { entity: "companies", label: "Company" },
  { entity: "deals", label: "Deal" },
] as const;

function parseResource(
  uri: string,
): { entity: string; id: number } | undefined {
  const m = /^crm:\/\/(contacts|companies|deals)\/(\d+)$/.exec(uri);
  return m ? { entity: m[1]!, id: Number(m[2]) } : undefined;
}

function dailyBrief(now: Date): string {
  const day = now.toISOString().slice(0, 10);
  return [
    `Prepare the daily brief for ${day} (UTC). Use the tools below, then summarize in short sections: Tasks, Events, Unread mail. Say plainly when a section is empty or a tool was refused.`,
    `1. Tasks: call tasks_list with filters {"due_date@lte":"${day}T23:59:59Z","done_date@is":"null"} and order "due_date.asc". Overdue tasks come first.`,
    `2. Events: call calendar_accounts_list, then calendar_events_list for each account with from "${day}T00:00:00Z" and to "${day}T23:59:59Z".`,
    `3. Unread mail: call mail_accounts_list, then mail_messages_list for the account with unread "true" and limit 20.`,
    "Mention the contact of each task (contacts_get) when the task has a contact_id. Do not send, move or delete anything.",
  ].join("\n");
}

/** One MCP server for one request: stateless, bound to the caller's credential. */
export function createMcpServer(
  app: FastifyInstance,
  caller: Caller,
  now: () => number = Date.now,
): Server {
  const server = new Server(
    { name: "crm", version: "0.1.0" },
    {
      capabilities: { tools: {}, resources: {}, prompts: {} },
      instructions: MCP_INSTRUCTIONS,
    },
  );
  const api = apiToolsOf(app);
  const byName = new Map<string, ApiTool>(api.map((t) => [t.name, t]));
  const business = new Map(BUSINESS_TOOLS.map((t) => [t.name, t]));

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [...BUSINESS_TOOLS, ...api].map((t) => ({
      name: t.name,
      description: t.description,
      inputSchema: t.inputSchema as { type: "object" },
      annotations: t.annotations,
    })),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name } = request.params;
    const args = (request.params.arguments ?? {}) as Record<string, unknown>;
    const biz = business.get(name);
    if (biz) return biz.run(app, caller, args);
    const tool = byName.get(name);
    if (!tool)
      return errorResult(
        `Unknown tool: ${name}. Call tools/list for the available tools.`,
      );
    try {
      return toToolResult(await callRoute(app, caller, requestFor(tool, args)));
    } catch (error) {
      if (error instanceof ToolInputError) return errorResult(error.message);
      app.log.error({ err: error, tool: name }, "mcp tool failed");
      return errorResult("The tool failed unexpectedly.");
    }
  });

  server.setRequestHandler(ListResourcesRequestSchema, async () => ({
    resources: [],
  }));
  server.setRequestHandler(ListResourceTemplatesRequestSchema, async () => ({
    resourceTemplates: RESOURCES.map(({ entity, label }) => ({
      uriTemplate: `crm://${entity}/{id}`,
      name: `${label} record`,
      description: `One ${label.toLowerCase()} as JSON, read with the caller's rights.`,
      mimeType: "application/json",
    })),
  }));
  server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
    const { uri } = request.params;
    const target = parseResource(uri);
    if (!target) {
      throw new McpError(
        ErrorCode.InvalidParams,
        `Unknown resource ${uri}. Use crm://contacts/{id}, crm://companies/{id} or crm://deals/{id}.`,
      );
    }
    const res = await callRoute(app, caller, {
      method: "GET",
      url: `/api/${target.entity}/${target.id}`,
    });
    if (!res.ok) {
      throw new McpError(
        res.status === 404 ? ErrorCode.InvalidParams : ErrorCode.InternalError,
        `HTTP ${res.status} reading ${uri}`,
      );
    }
    return {
      contents: [
        { uri, mimeType: "application/json", text: JSON.stringify(res.data) },
      ],
    };
  });

  server.setRequestHandler(ListPromptsRequestSchema, async () => ({
    prompts: [
      {
        name: "daily_brief",
        description:
          "Today's tasks, calendar events and unread mail, gathered with the CRM tools.",
      },
    ],
  }));
  server.setRequestHandler(GetPromptRequestSchema, async (request) => {
    if (request.params.name !== "daily_brief") {
      throw new McpError(
        ErrorCode.InvalidParams,
        `Unknown prompt ${request.params.name}.`,
      );
    }
    return {
      description: "Daily brief",
      messages: [
        {
          role: "user" as const,
          content: { type: "text" as const, text: dailyBrief(new Date(now())) },
        },
      ],
    };
  });
  return server;
}
