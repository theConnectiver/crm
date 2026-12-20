import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { writeAudit } from "../audit.ts";
import { approvalEvent } from "../agentEvents/events.ts";
import { actorOf } from "../auth/guard.ts";
import type { Db } from "../db/open.ts";
import { HttpError, errorBodySchema } from "../errors.ts";
import { stalwartAs } from "../stalwart/admin/index.ts";
import { requesterOf, type Gate } from "./gate.ts";
import { redactText } from "./redact.ts";
import { STATUSES, type PendingAction } from "./store.ts";
import { undoAudit } from "./undo.ts";

const errors = {
  400: errorBodySchema,
  401: errorBodySchema,
  403: errorBodySchema,
  404: errorBodySchema,
  409: errorBodySchema,
  422: errorBodySchema,
};

const actionSchema = z.object({
  id: z.number().int(),
  createdAt: z.string(),
  requester: z.string(),
  userId: z.number().int().nullable(),
  method: z.string(),
  url: z.string(),
  body: z.unknown(),
  summary: z
    .string()
    .describe("What the action does, in French, for the approver"),
  preview: z
    .unknown()
    .describe("Snapshot of the records a delete or merge concerns"),
  status: z.enum(STATUSES),
  decidedBy: z.string().nullable(),
  decidedAt: z.string().nullable(),
  resultStatus: z.number().int().nullable(),
  resultBody: z.unknown(),
  expiresAt: z.string(),
  risk: z.enum(["high", "medium"]).describe("Risk label of the action type"),
});

type Viewer =
  { kind: "session"; userId: number } | { kind: "bearer"; requester: string };

function viewerOf(db: Db, request: FastifyRequest): Viewer {
  const p = request.principal;
  if (p?.kind === "session" && p.oauth) {
    // An OAuth token sees the actions of its own grant only.
    return { kind: "bearer", requester: requesterOf(p) };
  }
  if (p?.kind === "session") {
    const user = db
      .prepare("select id, role from users where email = ?")
      .get(p.email) as { id: number; role: string } | undefined;
    if (!user) throw new HttpError(403, "Unknown user.");
    return { kind: "session", userId: user.id };
  }
  return {
    kind: "bearer",
    requester: requesterOf(p as { kind: string; id?: unknown }),
  };
}

const mayRead = (viewer: Viewer, action: PendingAction): boolean =>
  viewer.kind === "bearer"
    ? action.requester === viewer.requester
    : action.userId === viewer.userId;

/** Run an approved internal action as the approver; a failure is a stored 500, never a throw. */
async function runInternal(
  gate: Gate,
  request: FastifyRequest,
  action: PendingAction,
  body: string | null,
  approvedBy: string,
): Promise<{ status: number; body: string }> {
  const handler = gate.internal.get(action.url);
  if (!handler || !request.actor) {
    return { status: 500, body: "No handler for this action." };
  }
  try {
    return await handler({
      actionId: action.id,
      body: body === null ? null : (JSON.parse(body) as unknown),
      admin: stalwartAs(request.actor),
      approvedBy,
    });
  } catch (error) {
    const status = error instanceof HttpError ? error.statusCode : 502;
    return {
      status,
      body: JSON.stringify({
        error: error instanceof Error ? error.message : "Send failed.",
      }),
    };
  }
}

export async function approvalRoutes(
  app: FastifyInstance,
  { db, gate }: { db: Db; gate: Gate },
): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const { store } = gate;
  const tags = ["approvals"];
  const params = z.object({ id: z.coerce.number().int().min(1) });

  const load = (request: FastifyRequest, id: number): PendingAction => {
    const action = store.find(id);
    // Not yours reads as not found, so ids cannot be probed.
    if (!action || !mayRead(viewerOf(db, request), action)) {
      throw new HttpError(404, "Pending action not found.");
    }
    return action;
  };

  r.get(
    "/api/approvals",
    {
      config: { policy: "session-or-token" },
      schema: {
        operationId: "approvals_list",
        tags,
        summary:
          "List pending actions (yours: those of your user, or of your own grant or key)",
        querystring: z.object({
          status: z.enum(STATUSES).optional(),
          limit: z.coerce.number().int().min(1).max(200).default(50),
          offset: z.coerce.number().int().min(0).default(0),
        }),
        response: { 200: z.array(actionSchema), ...errors },
      },
    },
    async (request) => {
      const viewer = viewerOf(db, request);
      const { status, limit, offset } = request.query;
      return store.list({
        status,
        limit,
        offset,
        ...(viewer.kind === "bearer"
          ? { requester: viewer.requester }
          : { userId: viewer.userId }),
      });
    },
  );

  r.get(
    "/api/approvals/:id",
    {
      config: { policy: "session-or-token" },
      schema: {
        operationId: "approvals_get",
        tags,
        summary: "Read one pending action and its outcome",
        params,
        response: { 200: actionSchema, ...errors },
      },
    },
    async (request) => load(request, request.params.id),
  );

  const decide =
    (to: "approved" | "rejected") =>
    async (request: FastifyRequest<{ Params: { id: number } }>) => {
      const action = load(request, request.params.id);
      const by = actorOf(request) ?? "unknown";
      if (!store.decide(action.id, to, by)) {
        // The store expires due rows first, so a late approval reads as expired.
        const now = store.find(action.id)!;
        throw new HttpError(
          409,
          now.status === "expired"
            ? "Cette action a expiré : elle ne peut plus être exécutée. Demandez à l'IA de la renvoyer."
            : `This action is already ${now.status}.`,
        );
      }
      writeAudit(db, {
        actor: by,
        action: "update",
        entity: "pending_actions",
        recordId: action.id,
        before: { status: "pending" },
        after: { status: to, decidedBy: by },
      });
      if (to === "rejected") {
        // AI-1: the resolution event, with no result to carry.
        approvalEvent(db, {
          userId: action.userId,
          approvalId: action.id,
          decision: "rejected",
        });
      }
      if (to === "approved") {
        const principal = store.principalOf(action.id)!;
        const replayBody = store.replayBodyOf(action.id);
        const res =
          principal.kind === "internal"
            ? await runInternal(gate, request, action, replayBody, by)
            : await gate.replay(principal, {
                method: action.method,
                url: action.url,
                body: replayBody,
              });
        const outcome = store.finish(action.id, res.status, res.body);
        // AI-1: the resolution event carries the outcome and its result.
        approvalEvent(db, {
          userId: action.userId,
          approvalId: action.id,
          decision: "approved",
          outcome,
          resultStatus: res.status,
          resultBody: redactText(res.body).text,
        });
        writeAudit(db, {
          actor: by,
          action: "update",
          entity: "pending_actions",
          recordId: action.id,
          before: { status: "approved" },
          after: { status: outcome, resultStatus: res.status },
        });
      }
      return store.find(action.id)!;
    };

  r.post(
    "/api/approvals/:id/approve",
    {
      config: { policy: "session" },
      schema: {
        operationId: "approvals_approve",
        tags,
        summary:
          "Approve a pending action and run it as its original requester",
        description:
          "Session only. The stored request is replayed once; the answer carries its outcome (status executed or failed, resultStatus, resultBody).",
        params,
        body: z.object({}).strict().nullish(),
        response: { 200: actionSchema, ...errors },
      },
    },
    decide("approved"),
  );

  r.post(
    "/api/approvals/:id/reject",
    {
      config: { policy: "session" },
      schema: {
        operationId: "approvals_reject",
        tags,
        summary: "Reject a pending action; nothing runs",
        params,
        body: z.object({}).strict().nullish(),
        response: { 200: actionSchema, ...errors },
      },
    },
    decide("rejected"),
  );

  r.post(
    "/api/undo/:auditId",
    {
      config: { policy: "session-or-token" },
      schema: {
        operationId: "undo",
        tags,
        summary: "Undo one audited change of a CRM record",
        description:
          "Restores the before snapshot of an audit entry (create: deleted, update: previous values, delete: recreated with the same id). Audited itself; 409 when the record changed since.",
        params: z.object({ auditId: z.coerce.number().int().min(1) }),
        body: z.object({}).strict().nullish(),
        response: {
          200: z.object({
            auditId: z.number().int(),
            action: z.enum(["create", "update", "delete"]),
            entity: z.string(),
            recordId: z.number().int(),
            record: z.record(z.string(), z.unknown()).nullable(),
          }),
          ...errors,
        },
      },
    },
    async (request) => undoAudit(db, request.params.auditId, actorOf(request)),
  );
}
