// Automations API (CRM-2). Policy "session-or-oauth": the owner's session, or an
// OAuth grant limited by scopes (settings:read / settings:write). A rule is
// owner-scoped; the super-admin sees and disables every rule. The signing secret
// is generated here, returned once at creation and never read back.
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { isIP } from "node:net";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import { writeAudit } from "../audit.ts";
import type { Db } from "../db/open.ts";
import { errorBodySchema, HttpError } from "../errors.ts";
import { newSecret, seal } from "./sign.ts";

export const TRIGGERS = [
  "deal.stage_changed",
  "contact.created",
  "task.created",
  "task.due",
] as const;

const condition = z
  .object({
    field: z.string().regex(/^[a-z_][a-z0-9_]{0,40}$/),
    op: z.enum(["eq", "neq"]),
    value: z.union([z.string().max(200), z.number(), z.boolean(), z.null()]),
  })
  .strict();

const createBody = z
  .object({
    name: z.string().trim().min(1).max(100),
    trigger: z.enum(TRIGGERS),
    conditions: z.array(condition).max(5).default([]),
    action: z.enum(["webhook", "create_task"]),
    url: z.string().max(2048).optional(),
    taskText: z.string().trim().min(1).max(500).optional(),
    taskDueDays: z.number().int().min(0).max(365).optional(),
  })
  .strict();

const out = z.object({
  id: z.number().int(),
  ownerId: z.number().int(),
  name: z.string(),
  trigger: z.enum(TRIGGERS),
  conditions: z.array(condition),
  action: z.enum(["webhook", "create_task"]),
  url: z.string().nullable(),
  taskText: z.string().nullable(),
  taskDueDays: z.number().int().nullable(),
  enabled: z.boolean(),
  createdAt: z.number().int(),
});

const delivery = z.object({
  id: z.number().int(),
  eventKey: z.string(),
  status: z.enum(["pending", "sent", "failed"]),
  attempts: z.number().int(),
  httpStatus: z.number().int().nullable(),
  error: z.string().nullable(),
  createdAt: z.number().int(),
  finishedAt: z.number().int().nullable(),
});

type Row = {
  id: number;
  owner_id: number;
  name: string;
  trigger: (typeof TRIGGERS)[number];
  conditions_json: string;
  action: "webhook" | "create_task";
  webhook_url: string | null;
  task_text: string | null;
  task_due_days: number | null;
  enabled: number;
  created_at: number;
};

const toOut = (r: Row): z.infer<typeof out> => ({
  id: r.id,
  ownerId: r.owner_id,
  name: r.name,
  trigger: r.trigger,
  conditions: JSON.parse(r.conditions_json) as z.infer<typeof condition>[],
  action: r.action,
  url: r.webhook_url,
  taskText: r.task_text,
  taskDueDays: r.task_due_days,
  enabled: r.enabled === 1,
  createdAt: r.created_at,
});

/** The URL a webhook may use: https, default port, no credentials, a named allowed host. */
export function checkWebhookUrl(
  raw: string,
  allowed: readonly string[],
): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new HttpError(400, "The webhook URL is not valid.");
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "") {
    throw new HttpError(
      400,
      "The webhook URL must be https without credentials.",
    );
  }
  if (url.port !== "")
    throw new HttpError(400, "The webhook URL cannot set a port.");
  const host = url.hostname;
  if (isIP(host) !== 0 || host.startsWith("[")) {
    throw new HttpError(400, "The webhook URL must use a host name.");
  }
  if (!allowed.includes(host.toLowerCase())) {
    throw new HttpError(400, "This host is not in the webhook allowlist.");
  }
  return url.toString();
}

export type AutomationRoutesDeps = {
  db: Db;
  /** Session secret that seals the signing secrets. */
  secret: string;
  allowedHosts: readonly string[];
  now?: () => number;
};

const errors = {
  400: errorBodySchema,
  401: errorBodySchema,
  403: errorBodySchema,
  404: errorBodySchema,
};

export async function automationRoutes(
  app: FastifyInstance,
  { db, secret, allowedHosts, now = Date.now }: AutomationRoutesDeps,
): Promise<void> {
  applyPolicy(app, "session-or-oauth");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["automations"];

  const who = (request: FastifyRequest) => {
    const p = request.principal;
    if (p?.kind !== "session") throw new HttpError(403, "Session required.");
    const u = db
      .prepare("select id, role from users where email = ?")
      .get(p.email) as { id: number; role: string } | undefined;
    if (!u) throw new HttpError(403, "Unknown user.");
    return { id: u.id, admin: u.role === "super-admin", actor: p.email };
  };
  const find = (id: number, me: ReturnType<typeof who>): Row => {
    const row = db.prepare("select * from automations where id = ?").get(id) as
      Row | undefined;
    if (!row || (!me.admin && row.owner_id !== me.id)) {
      throw new HttpError(404, "Automation not found.");
    }
    return row;
  };
  const idParam = z.object({ id: z.coerce.number().int().positive() });

  r.get(
    "/api/automations",
    {
      schema: {
        tags,
        summary: "List automations (own; all for the super-admin)",
        response: { 200: z.array(out), ...errors },
      },
    },
    async (request) => {
      const me = who(request);
      const rows = (
        me.admin
          ? db.prepare("select * from automations order by id desc").all()
          : db
              .prepare(
                "select * from automations where owner_id = ? order by id desc",
              )
              .all(me.id)
      ) as Row[];
      return rows.map(toOut);
    },
  );

  r.post(
    "/api/automations",
    {
      schema: {
        tags,
        summary:
          "Create an automation. A webhook gets a signing secret, shown once in this answer",
        body: createBody,
        response: {
          201: out.extend({ secret: z.string().nullable() }),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      const me = who(request);
      const b = request.body;
      let url: string | null = null;
      let secretValue: string | null = null;
      if (b.action === "webhook") {
        if (b.url === undefined)
          throw new HttpError(400, "A webhook needs a URL.");
        url = checkWebhookUrl(b.url, allowedHosts);
        secretValue = newSecret();
      } else if (b.taskText === undefined) {
        throw new HttpError(400, "A task action needs a text.");
      }
      if (b.trigger === "deal.stage_changed" && b.action === "create_task") {
        throw new HttpError(400, "A deal has no contact to attach a task to.");
      }
      const row = db.transaction(() => {
        const created = db
          .prepare(
            `insert into automations
               (owner_id, name, trigger, conditions_json, action, webhook_url,
                secret_sealed, task_text, task_due_days, created_at)
             values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) returning *`,
          )
          .get(
            me.id,
            b.name,
            b.trigger,
            JSON.stringify(b.conditions),
            b.action,
            url,
            secretValue === null ? null : seal(secret, secretValue),
            b.action === "create_task" ? (b.taskText ?? null) : null,
            b.action === "create_task" ? (b.taskDueDays ?? null) : null,
            now(),
          ) as Row;
        writeAudit(db, {
          actor: me.actor,
          action: "create",
          entity: "automations",
          recordId: created.id,
          after: toOut(created),
        });
        return created;
      })();
      return reply.code(201).send({ ...toOut(row), secret: secretValue });
    },
  );

  r.patch(
    "/api/automations/:id",
    {
      schema: {
        tags,
        summary: "Enable or disable an automation",
        params: idParam,
        body: z.object({ enabled: z.boolean() }).strict(),
        response: { 200: out, ...errors },
      },
    },
    async (request) => {
      const me = who(request);
      const before = find(request.params.id, me);
      const after = db.transaction(() => {
        const row = db
          .prepare(
            "update automations set enabled = ? where id = ? returning *",
          )
          .get(request.body.enabled ? 1 : 0, before.id) as Row;
        writeAudit(db, {
          actor: me.actor,
          action: "update",
          entity: "automations",
          recordId: before.id,
          before: toOut(before),
          after: toOut(row),
        });
        return row;
      })();
      return toOut(after);
    },
  );

  r.get(
    "/api/automations/:id/deliveries",
    {
      schema: {
        tags,
        summary: "Delivery log of an automation (last 100)",
        params: idParam,
        response: { 200: z.array(delivery), ...errors },
      },
    },
    async (request) => {
      const row = find(request.params.id, who(request));
      const rows = db
        .prepare(
          `select id, event_key, status, attempts, http_status, error, created_at, finished_at
           from automation_deliveries where automation_id = ? order by id desc limit 100`,
        )
        .all(row.id) as Record<string, unknown>[];
      return rows.map((d) => ({
        id: d["id"] as number,
        eventKey: d["event_key"] as string,
        status: d["status"] as "pending" | "sent" | "failed",
        attempts: d["attempts"] as number,
        httpStatus: d["http_status"] as number | null,
        error: d["error"] as string | null,
        createdAt: d["created_at"] as number,
        finishedAt: d["finished_at"] as number | null,
      }));
    },
  );
}
