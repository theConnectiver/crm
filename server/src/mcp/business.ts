// See adr/ADR-020-mcp-server-from-openapi.md
import {
  callRoute,
  toToolResult,
  errorResult,
  type Caller,
  type RouteResult,
  type ToolResult,
} from "./call.ts";
import type { FastifyInstance } from "fastify";
import type { ToolAnnotations } from "./tools.ts";

export type BusinessTool = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: ToolAnnotations;
  run: (
    app: FastifyInstance,
    caller: Caller,
    args: Record<string, unknown>,
  ) => Promise<ToolResult>;
};

const read = (title: string): ToolAnnotations => ({
  title,
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
});

const asId = (v: unknown, label: string): number => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1)
    throw new Error(`${label} must be a positive integer.`);
  return n;
};

const summarize = (r: RouteResult) =>
  r.ok ? r.data : { error: true, status: r.status, data: r.data };

const searchEverything: BusinessTool = {
  name: "search_everything",
  description:
    "Global search: one call over CRM records (companies, contacts, deals, tasks, notes, quotes, sequences, tags) and the caller's own mails and calendar events. Start here when the user names a person, company, deal, quote, sequence, tag or topic without an id. Every word of the query must match. Returns {records, messaging}; a part that failed (for example mail with an API key that has no mailbox) is replaced by an error object. Read-only. Composes search_records and search_messaging. Sequences are the caller's own; an API key sees no quote or sequence, like the routes that refuse it.",
  inputSchema: {
    type: "object",
    properties: {
      query: {
        type: "string",
        minLength: 1,
        maxLength: 200,
        description: "Words to find.",
      },
      limit: {
        type: "integer",
        minimum: 1,
        maximum: 200,
        description: "Max rows per resource (default 20).",
      },
    },
    required: ["query"],
    additionalProperties: false,
  },
  annotations: read("Search everything"),
  async run(app, caller, args) {
    const q = String(args["query"] ?? "").trim();
    if (!q) return errorResult("query must not be empty.");
    const limit = String(args["limit"] ?? 20);
    const [records, messaging] = await Promise.all([
      callRoute(app, caller, {
        method: "GET",
        url: "/api/search",
        query: { q, max_results: limit },
      }),
      callRoute(app, caller, {
        method: "GET",
        url: "/api/search/messaging",
        query: { q, limit },
      }),
    ]);
    if (!records.ok && !messaging.ok) return toToolResult(records);
    return toToolResult({
      status: 200,
      ok: true,
      data: { records: summarize(records), messaging: summarize(messaging) },
    });
  },
};

const contactOverview: BusinessTool = {
  name: "contact_overview",
  description:
    "Everything about one contact in one call: the contact, its company, open tasks, latest notes, deals that include it, and its last mails (the mail part needs a login that owns a mailbox and is an error object otherwise). Use after search_everything or contacts_list gave you the contact id. Read-only. Composes contacts_get, companies_get, tasks_list, contact_notes_list, deals_list and contacts_timeline_get.",
  inputSchema: {
    type: "object",
    properties: {
      id: { type: "integer", minimum: 1, description: "Contact id." },
    },
    required: ["id"],
    additionalProperties: false,
  },
  annotations: read("Contact overview"),
  async run(app, caller, args) {
    let id: number;
    try {
      id = asId(args["id"], "id");
    } catch (e) {
      return errorResult((e as Error).message);
    }
    const get = (url: string, query?: Record<string, string>) =>
      callRoute(app, caller, { method: "GET", url, query });
    const contact = await get(`/api/contacts/${id}`);
    if (!contact.ok) return toToolResult(contact);
    const companyId = (contact.data as { company_id?: unknown }).company_id;
    const [company, tasks, notes, deals, mails] = await Promise.all([
      typeof companyId === "number"
        ? get(`/api/companies/${companyId}`)
        : Promise.resolve(null),
      get("/api/tasks", {
        "contact_id@eq": String(id),
        "done_date@is": "null",
        order: "due_date.asc",
        limit: "50",
      }),
      get("/api/contact_notes", {
        "contact_id@eq": String(id),
        order: "date.desc",
        limit: "10",
      }),
      get("/api/deals", {
        "contact_ids@cs": `{${id}}`,
        order: "updated_at.desc",
        limit: "50",
      }),
      get(`/api/contacts/${id}/timeline`, { kinds: "mail", limit: "5" }),
    ]);
    return toToolResult({
      status: 200,
      ok: true,
      data: {
        contact: contact.data,
        company: company ? summarize(company) : null,
        open_tasks: summarize(tasks),
        latest_notes: summarize(notes),
        deals: summarize(deals),
        last_mails: summarize(mails),
      },
    });
  },
};

const scheduleFollowUp: BusinessTool = {
  name: "schedule_follow_up",
  description:
    "Create a follow-up task for a contact, due at a given date. Use when the user says 'remind me to call X on Friday'. Resolve the contact id first (search_everything). due_date is an ISO date or date-time (2026-12-24 or 2026-12-24T09:00:00Z); convert relative dates yourself from today's date. Writes one task; sends nothing. Composes tasks_create.",
  inputSchema: {
    type: "object",
    properties: {
      contact_id: {
        type: "integer",
        minimum: 1,
        description: "Contact the follow-up is about.",
      },
      due_date: { type: "string", description: "ISO 8601 date or date-time." },
      text: {
        type: "string",
        minLength: 1,
        description: "What to do, e.g. 'Call to discuss the quote'.",
      },
      type: {
        type: "string",
        description:
          "Optional task type (the CRM's task types, e.g. call, email, todo).",
      },
    },
    required: ["contact_id", "due_date", "text"],
    additionalProperties: false,
  },
  annotations: {
    title: "Schedule a follow-up",
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  async run(app, caller, args) {
    let contactId: number;
    try {
      contactId = asId(args["contact_id"], "contact_id");
    } catch (e) {
      return errorResult((e as Error).message);
    }
    const due = String(args["due_date"] ?? "");
    if (!due || Number.isNaN(Date.parse(due)))
      return errorResult("due_date must be an ISO 8601 date or date-time.");
    const text = String(args["text"] ?? "").trim();
    if (!text) return errorResult("text must not be empty.");
    const body: Record<string, unknown> = {
      contact_id: contactId,
      due_date: due,
      text,
    };
    if (typeof args["type"] === "string" && args["type"])
      body["type"] = args["type"];
    return toToolResult(
      await callRoute(app, caller, { method: "POST", url: "/api/tasks", body }),
    );
  },
};

export const BUSINESS_TOOLS: readonly BusinessTool[] = [
  searchEverything,
  contactOverview,
  scheduleFollowUp,
];
