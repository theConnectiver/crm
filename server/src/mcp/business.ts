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

const write = (title: string): ToolAnnotations => ({
  title,
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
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

// Composite write tools below. Each step goes through the real route with the
// caller's own credential, so the guard, the role scopes, the approval gate
// and the audit log apply exactly as they do for the single-route tools.

/** 180 leaves room for the ":step" suffix under the gate's 200-character cap. */
const IDEMPOTENCY_KEY = /^[\x21-\x7e]{1,180}$/;

const idempotencyKeyOf = (
  args: Record<string, unknown>,
): string | undefined => {
  const raw = args["idempotency_key"];
  if (raw === undefined || raw === null) return undefined;
  const key = String(raw);
  if (!IDEMPOTENCY_KEY.test(key)) {
    throw new Error(
      "idempotency_key must be 1 to 180 printable ASCII characters.",
    );
  }
  return key;
};

/**
 * The gate keys a replay on method + url + body, so each step of a composite
 * tool derives its own key from the one the caller passed.
 */
const stepKey = (key: string | undefined, step: string): string | undefined =>
  key === undefined ? undefined : `${key}:${step}`;

const dateArg = (value: unknown, label: string): string | undefined => {
  if (value === undefined || value === null || value === "") return undefined;
  const text = String(value);
  if (Number.isNaN(Date.parse(text))) {
    throw new Error(`${label} must be an ISO 8601 date or date-time.`);
  }
  return text;
};

const given = (value: unknown): boolean =>
  value !== undefined && value !== null && String(value).trim() !== "";

const IDEMPOTENCY_KEY_PROPERTY = {
  type: "string",
  description:
    "Retry-safe key, 1 to 180 printable characters. A retry with the same key and the same arguments changes nothing.",
} as const;

type TargetKind = "contact" | "company" | "deal";

const PLURAL: Record<TargetKind, string> = {
  contact: "contacts",
  company: "companies",
  deal: "deals",
};

const LOOKUP: Record<
  TargetKind,
  { url: string; name: (row: Record<string, unknown>) => string }
> = {
  contact: {
    url: "/api/contacts_summary",
    name: (row) =>
      [row["first_name"], row["last_name"]]
        .filter((part) => typeof part === "string" && part !== "")
        .join(" "),
  },
  company: { url: "/api/companies", name: (row) => String(row["name"] ?? "") },
  deal: { url: "/api/deals", name: (row) => String(row["name"] ?? "") },
};

type ResolvedTarget =
  { ok: true; id: number } | { ok: false; result: ToolResult };

/**
 * Resolve a target by id or by name. The lookup runs with the caller's own
 * rights, so a record the caller cannot read is not found. A name matching
 * several records is refused with the candidate ids.
 */
async function resolveTarget(
  app: FastifyInstance,
  caller: Caller,
  kind: TargetKind,
  idArg: unknown,
  nameArg: unknown,
): Promise<ResolvedTarget> {
  const hasId = given(idArg);
  const name = given(nameArg) ? String(nameArg).trim() : "";
  if (hasId && name) {
    return {
      ok: false,
      result: errorResult(`Pass either ${kind}_id or ${kind}_name, not both.`),
    };
  }
  if (!hasId && !name) {
    return {
      ok: false,
      result: errorResult(`Pass ${kind}_id or ${kind}_name.`),
    };
  }
  if (hasId) {
    try {
      return { ok: true, id: asId(idArg, `${kind}_id`) };
    } catch (e) {
      return { ok: false, result: errorResult((e as Error).message) };
    }
  }
  const spec = LOOKUP[kind];
  const res = await callRoute(app, caller, {
    method: "GET",
    url: spec.url,
    query: { q: name, limit: "10" },
  });
  if (!res.ok) return { ok: false, result: toToolResult(res) };
  const rows = (Array.isArray(res.data) ? res.data : []) as Record<
    string,
    unknown
  >[];
  const candidates = rows.map((row) => ({
    id: Number(row["id"]),
    name: spec.name(row),
  }));
  const exact = candidates.filter(
    (c) => c.name.toLowerCase() === name.toLowerCase(),
  );
  const pick =
    candidates.length === 1
      ? candidates[0]
      : exact.length === 1
        ? exact[0]
        : undefined;
  if (pick) return { ok: true, id: pick.id };
  if (candidates.length === 0) {
    return {
      ok: false,
      result: errorResult(`No ${kind} matches "${name}".`),
    };
  }
  return {
    ok: false,
    result: errorResult(
      `Several ${PLURAL[kind]} match "${name}": ${candidates
        .slice(0, 5)
        .map((c) => `${c.id} (${c.name})`)
        .join(", ")}. Pass the ${kind}_id.`,
    ),
  };
}

const searchEverything: BusinessTool = {
  name: "search_everything",
  description:
    "Global search: one call over CRM records (companies, contacts, deals, tasks, notes, quotes, sequences and tags) and the caller's own mails and calendar events. Start here when the user names a person, company, deal, quote or topic without an id. Every word of the query must match. A sequence is the caller's own data: only their own sequences come back (the super-admin sees all). Returns {records, messaging}; a part that failed (for example mail with an API key that has no mailbox) is replaced by an error object. Read-only. Composes search_records and search_messaging.",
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

const logCall: BusinessTool = {
  name: "log_call",
  description:
    "Log a call with a contact: writes a note on the contact (it shows in the activity log) and, when follow_up_date is set, a follow-up task of type call. Pass contact_id or contact_name (exact lookup; an ambiguous name is refused with the candidate ids). date and follow_up_date are ISO 8601; convert relative dates yourself from today's date. Composes contact_notes_create and tasks_create. Writes data. Pass idempotency_key to make a retry safe: the same key with the same arguments creates nothing twice.",
  inputSchema: {
    type: "object",
    properties: {
      contact_id: { type: "integer", minimum: 1, description: "Contact id." },
      contact_name: {
        type: "string",
        description: "Contact name, when the id is unknown.",
      },
      text: {
        type: "string",
        minLength: 1,
        description: "What the call was about; written as the note text.",
      },
      date: {
        type: "string",
        description: "ISO 8601 date-time of the call (default: now).",
      },
      follow_up_date: {
        type: "string",
        description:
          "ISO 8601 due date of the follow-up task; no task is created when omitted.",
      },
      follow_up_text: {
        type: "string",
        description:
          "Text of the follow-up task (default: 'Follow up on the call').",
      },
      idempotency_key: IDEMPOTENCY_KEY_PROPERTY,
    },
    required: ["text"],
    additionalProperties: false,
  },
  annotations: write("Log a call"),
  async run(app, caller, args) {
    let key: string | undefined;
    let date: string | undefined;
    let followUpDate: string | undefined;
    try {
      key = idempotencyKeyOf(args);
      date = dateArg(args["date"], "date");
      followUpDate = dateArg(args["follow_up_date"], "follow_up_date");
    } catch (e) {
      return errorResult((e as Error).message);
    }
    const text = String(args["text"] ?? "").trim();
    if (!text) return errorResult("text must not be empty.");
    const target = await resolveTarget(
      app,
      caller,
      "contact",
      args["contact_id"],
      args["contact_name"],
    );
    if (!target.ok) return target.result;
    const noteBody: Record<string, unknown> = {
      contact_id: target.id,
      text,
    };
    if (date !== undefined) noteBody["date"] = date;
    const note = await callRoute(app, caller, {
      method: "POST",
      url: "/api/contact_notes",
      body: noteBody,
      idempotencyKey: stepKey(key, "note"),
    });
    if (!note.ok || note.status === 202) return toToolResult(note);
    let task: RouteResult | null = null;
    if (followUpDate !== undefined) {
      const followUpText =
        String(args["follow_up_text"] ?? "").trim() || "Follow up on the call";
      task = await callRoute(app, caller, {
        method: "POST",
        url: "/api/tasks",
        body: {
          contact_id: target.id,
          due_date: followUpDate,
          text: followUpText,
          type: "call",
        },
        idempotencyKey: stepKey(key, "task"),
      });
      if (!task.ok || task.status === 202) return toToolResult(task);
    }
    return toToolResult({
      status: 200,
      ok: true,
      data: {
        contact_id: target.id,
        note: note.data,
        task: task ? task.data : null,
      },
    });
  },
};

const moveDealStage: BusinessTool = {
  name: "move_deal_stage",
  description:
    "Move a deal to another stage and record the reason as a note on the deal. Pass deal_id or deal_name (exact lookup; an ambiguous name is refused with the candidate ids). stage is the target stage key; reason is written as a deal note of type stage_change. Composes deals_update and deal_notes_create. Writes data. Pass idempotency_key to make a retry safe.",
  inputSchema: {
    type: "object",
    properties: {
      deal_id: { type: "integer", minimum: 1, description: "Deal id." },
      deal_name: {
        type: "string",
        description: "Deal name, when the id is unknown.",
      },
      stage: { type: "string", minLength: 1, description: "Target stage key." },
      reason: {
        type: "string",
        minLength: 1,
        description: "Why the deal moves; written as a note on the deal.",
      },
      idempotency_key: IDEMPOTENCY_KEY_PROPERTY,
    },
    required: ["stage", "reason"],
    additionalProperties: false,
  },
  annotations: write("Move a deal to another stage"),
  async run(app, caller, args) {
    let key: string | undefined;
    try {
      key = idempotencyKeyOf(args);
    } catch (e) {
      return errorResult((e as Error).message);
    }
    const stage = String(args["stage"] ?? "").trim();
    if (!stage) return errorResult("stage must not be empty.");
    const reason = String(args["reason"] ?? "").trim();
    if (!reason) return errorResult("reason must not be empty.");
    const target = await resolveTarget(
      app,
      caller,
      "deal",
      args["deal_id"],
      args["deal_name"],
    );
    if (!target.ok) return target.result;
    const moved = await callRoute(app, caller, {
      method: "PATCH",
      url: `/api/deals/${target.id}`,
      body: { stage },
      idempotencyKey: stepKey(key, "stage"),
    });
    if (!moved.ok || moved.status === 202) return toToolResult(moved);
    const note = await callRoute(app, caller, {
      method: "POST",
      url: "/api/deal_notes",
      body: { deal_id: target.id, type: "stage_change", text: reason },
      idempotencyKey: stepKey(key, "note"),
    });
    if (!note.ok || note.status === 202) return toToolResult(note);
    return toToolResult({
      status: 200,
      ok: true,
      data: { deal_id: target.id, stage, deal: moved.data, note: note.data },
    });
  },
};

const NOTE_TARGETS = {
  contact: { url: "/api/contact_notes", column: "contact_id" },
  company: { url: "/api/company_notes", column: "company_id" },
  deal: { url: "/api/deal_notes", column: "deal_id" },
} as const;

const logNote: BusinessTool = {
  name: "log_note",
  description:
    "Write a note on a contact, a company or a deal. target is one of contact, company, deal; pass target_id or target_name (exact lookup; an ambiguous name is refused with the candidate ids). date is ISO 8601 (default: now). Composes contact_notes_create, company_notes_create or deal_notes_create. Writes data. Pass idempotency_key to make a retry safe.",
  inputSchema: {
    type: "object",
    properties: {
      target: {
        type: "string",
        enum: ["contact", "company", "deal"],
        description: "What the note is about.",
      },
      target_id: {
        type: "integer",
        minimum: 1,
        description: "Id of the contact, company or deal.",
      },
      target_name: {
        type: "string",
        description: "Name of the target, when the id is unknown.",
      },
      text: { type: "string", minLength: 1, description: "The note text." },
      date: {
        type: "string",
        description: "ISO 8601 date-time of the note (default: now).",
      },
      idempotency_key: IDEMPOTENCY_KEY_PROPERTY,
    },
    required: ["target", "text"],
    additionalProperties: false,
  },
  annotations: write("Log a note"),
  async run(app, caller, args) {
    let key: string | undefined;
    let date: string | undefined;
    try {
      key = idempotencyKeyOf(args);
      date = dateArg(args["date"], "date");
    } catch (e) {
      return errorResult((e as Error).message);
    }
    const target = String(args["target"] ?? "");
    if (!["contact", "company", "deal"].includes(target)) {
      return errorResult('target must be one of "contact", "company", "deal".');
    }
    const kind = target as TargetKind;
    const text = String(args["text"] ?? "").trim();
    if (!text) return errorResult("text must not be empty.");
    const resolved = await resolveTarget(
      app,
      caller,
      kind,
      args["target_id"],
      args["target_name"],
    );
    if (!resolved.ok) return resolved.result;
    const spec = NOTE_TARGETS[kind];
    const body: Record<string, unknown> = { [spec.column]: resolved.id, text };
    if (date !== undefined) body["date"] = date;
    return toToolResult(
      await callRoute(app, caller, {
        method: "POST",
        url: spec.url,
        body,
        idempotencyKey: stepKey(key, "note"),
      }),
    );
  },
};

type MappedLines =
  | { ok: true; lines: Record<string, unknown>[] }
  | { ok: false; message: string };

/** Validate the tool's snake_case lines and map them to the quotes route body. */
function mapLines(value: unknown): MappedLines {
  if (!Array.isArray(value) || value.length === 0) {
    return { ok: false, message: "lines must be a non-empty array." };
  }
  if (value.length > 100) {
    return { ok: false, message: "lines takes at most 100 entries." };
  }
  const lines: Record<string, unknown>[] = [];
  for (const [index, raw] of value.entries()) {
    const at = `lines[${index}]`;
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
      return { ok: false, message: `${at} must be an object.` };
    }
    const line = raw as Record<string, unknown>;
    const label = String(line["label"] ?? "").trim();
    if (!label) return { ok: false, message: `${at}.label must not be empty.` };
    const quantity = Number(line["quantity"]);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      return {
        ok: false,
        message: `${at}.quantity must be a positive number.`,
      };
    }
    const unitPriceCents = Number(line["unit_price_cents"]);
    if (!Number.isInteger(unitPriceCents) || unitPriceCents < 0) {
      return {
        ok: false,
        message: `${at}.unit_price_cents must be a non-negative integer.`,
      };
    }
    const vatRate = Number(line["vat_rate"]);
    if (!Number.isFinite(vatRate) || vatRate < 0 || vatRate > 100) {
      return {
        ok: false,
        message: `${at}.vat_rate must be a number between 0 and 100.`,
      };
    }
    const mapped: Record<string, unknown> = {
      label,
      quantity,
      unitPriceCents,
      vatRate,
    };
    if (given(line["discount_percent"])) {
      const discount = Number(line["discount_percent"]);
      if (!Number.isFinite(discount) || discount < 0 || discount > 100) {
        return {
          ok: false,
          message: `${at}.discount_percent must be a number between 0 and 100.`,
        };
      }
      mapped["discountPercent"] = discount;
    }
    if (given(line["product_id"])) {
      const productId = Number(line["product_id"]);
      if (!Number.isInteger(productId) || productId < 1) {
        return {
          ok: false,
          message: `${at}.product_id must be a positive integer.`,
        };
      }
      mapped["productId"] = productId;
    }
    lines.push(mapped);
  }
  return { ok: true, lines };
}

const quoteDraft: BusinessTool = {
  name: "quote_draft",
  description:
    "Create a draft quote with lines on a deal. Pass deal_id or deal_name, or company_id / company_name (the company must then have exactly one open deal). issued_on is the ISO date (YYYY-MM-DD) the quote is issued; convert relative dates yourself from today's date. Each line takes label, quantity, unit_price_cents, vat_rate and optionally discount_percent and product_id. The server assigns the quote number and the quote stays in draft status. The quotes routes need a login that may write deals (an OAuth grant with deals:write): an API key cannot use this tool. Composes quotes_create. Writes data. Pass idempotency_key to make a retry safe.",
  inputSchema: {
    type: "object",
    properties: {
      deal_id: { type: "integer", minimum: 1, description: "Deal id." },
      deal_name: {
        type: "string",
        description: "Deal name, when the id is unknown.",
      },
      company_id: {
        type: "integer",
        minimum: 1,
        description: "Company id; the quote goes on its single open deal.",
      },
      company_name: {
        type: "string",
        description: "Company name, when the id is unknown.",
      },
      issued_on: {
        type: "string",
        description: "ISO date (YYYY-MM-DD) the quote is issued.",
      },
      lines: {
        type: "array",
        minItems: 1,
        maxItems: 100,
        description:
          "Quote lines: label, quantity, unit_price_cents, vat_rate, optional discount_percent (0-100) and product_id.",
        items: {
          type: "object",
          properties: {
            label: { type: "string", minLength: 1 },
            quantity: { type: "number", exclusiveMinimum: 0 },
            unit_price_cents: { type: "integer", minimum: 0 },
            vat_rate: { type: "number", minimum: 0, maximum: 100 },
            discount_percent: { type: "number", minimum: 0, maximum: 100 },
            product_id: { type: "integer", minimum: 1 },
          },
          required: ["label", "quantity", "unit_price_cents", "vat_rate"],
          additionalProperties: false,
        },
      },
      idempotency_key: IDEMPOTENCY_KEY_PROPERTY,
    },
    required: ["issued_on", "lines"],
    additionalProperties: false,
  },
  annotations: write("Create a draft quote"),
  async run(app, caller, args) {
    let key: string | undefined;
    try {
      key = idempotencyKeyOf(args);
    } catch (e) {
      return errorResult((e as Error).message);
    }
    const issuedOn = String(args["issued_on"] ?? "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(issuedOn)) {
      return errorResult("issued_on must be an ISO date (YYYY-MM-DD).");
    }
    const mapped = mapLines(args["lines"]);
    if (!mapped.ok) return errorResult(mapped.message);
    const hasDeal = given(args["deal_id"]) || given(args["deal_name"]);
    const hasCompany = given(args["company_id"]) || given(args["company_name"]);
    if (hasDeal && hasCompany) {
      return errorResult(
        "Pass a deal (deal_id or deal_name) or a company (company_id or company_name), not both.",
      );
    }
    let dealId: number;
    if (hasDeal) {
      const target = await resolveTarget(
        app,
        caller,
        "deal",
        args["deal_id"],
        args["deal_name"],
      );
      if (!target.ok) return target.result;
      dealId = target.id;
    } else if (hasCompany) {
      const company = await resolveTarget(
        app,
        caller,
        "company",
        args["company_id"],
        args["company_name"],
      );
      if (!company.ok) return company.result;
      const found = await callRoute(app, caller, {
        method: "GET",
        url: `/api/companies/${company.id}`,
      });
      if (!found.ok) return toToolResult(found);
      const deals = await callRoute(app, caller, {
        method: "GET",
        url: "/api/deals",
        query: {
          "company_id@eq": String(company.id),
          "archived_at@is": "null",
          limit: "50",
        },
      });
      if (!deals.ok) return toToolResult(deals);
      const rows = (Array.isArray(deals.data) ? deals.data : []) as Record<
        string,
        unknown
      >[];
      if (rows.length === 0) {
        return errorResult(
          `Company ${company.id} has no open deal. Pass deal_id or deal_name.`,
        );
      }
      if (rows.length > 1) {
        return errorResult(
          `Company ${company.id} has ${rows.length} open deals: ${rows
            .slice(0, 5)
            .map((d) => `${String(d["id"])} (${String(d["name"] ?? "")})`)
            .join(", ")}. Pass deal_id or deal_name.`,
        );
      }
      dealId = Number(rows[0]?.["id"]);
    } else {
      return errorResult(
        "Pass deal_id, deal_name, company_id or company_name.",
      );
    }
    return toToolResult(
      await callRoute(app, caller, {
        method: "POST",
        url: "/api/quotes",
        body: { dealId, issuedOn, lines: mapped.lines },
        idempotencyKey: stepKey(key, "quote"),
      }),
    );
  },
};

export const BUSINESS_TOOLS: readonly BusinessTool[] = [
  searchEverything,
  contactOverview,
  scheduleFollowUp,
  logCall,
  moveDealStage,
  logNote,
  quoteDraft,
];
