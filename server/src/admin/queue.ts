import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import type { Db } from "../db/open.ts";
import type { QueuedMessage, WithId } from "../stalwart/admin/index.ts";
import { auditedCall } from "./audited.ts";
import { adminErrors, stalwartId } from "./domains.ts";
import { adminClient, notFound, viaStalwart } from "./shared.ts";

// Outgoing mail queue (SV-Server): list, detail, retry, delete. Only the
// envelope and the delivery state are read; the message content (blob) never.

/** Most queue entries read from Stalwart for one list or one "to do" pass. */
export const QUEUE_SCAN_LIMIT = 500;
const MESSAGE_MAX = 500;

export const QUEUE_STATES = ["scheduled", "failing", "failed"] as const;
export type QueueState = (typeof QUEUE_STATES)[number];

const recipientSchema = z.object({
  address: z.string(),
  /** Scheduled, Completed, TemporaryFailure or PermanentFailure. */
  status: z.string(),
  queueName: z.string(),
  retryCount: z.number(),
  retryDue: z.string(),
  error: z
    .object({
      type: z.string(),
      code: z.number().nullable(),
      enhanced: z.string().nullable(),
      host: z.string().nullable(),
      message: z.string().nullable(),
    })
    .nullable(),
});
export const queueItemSchema = z.object({
  id: z.string(),
  returnPath: z.string(),
  size: z.number(),
  createdAt: z.string(),
  nextRetry: z.string().nullable(),
  priority: z.number(),
  /** failed: a recipient is refused for good; failing: one is being retried. */
  state: z.enum(QUEUE_STATES),
  recipients: z.array(recipientSchema),
});
export const queueDetailSchema = queueItemSchema.extend({
  receivedFromIp: z.string(),
  receivedViaPort: z.number(),
  envId: z.string().nullable(),
  flags: z.array(z.string()),
});
export type QueueItem = z.infer<typeof queueItemSchema>;

const cut = (text: string | null): string | null =>
  text === null ? null : text.slice(0, MESSAGE_MAX);

export function toQueueItem(m: WithId<QueuedMessage>): QueueItem {
  const recipients = Object.entries(m.recipients ?? {})
    .map(([address, r]) => {
      const status = r.status["@type"];
      const failure =
        status === "TemporaryFailure" || status === "PermanentFailure"
          ? r.status
          : null;
      return {
        address,
        status,
        queueName: r.queueName,
        retryCount: r.retryCount,
        retryDue: r.retryDue,
        error: failure
          ? {
              type: failure.errorType,
              code: failure.responseCode,
              enhanced: failure.responseEnhanced,
              host: failure.responseHostname,
              message: cut(failure.responseMessage ?? failure.errorMessage),
            }
          : null,
      };
    })
    .sort((a, b) => a.address.localeCompare(b.address));
  const state: QueueState = recipients.some(
    (r) => r.status === "PermanentFailure",
  )
    ? "failed"
    : recipients.some((r) => r.status === "TemporaryFailure")
      ? "failing"
      : "scheduled";
  return {
    id: m.id,
    returnPath: m.returnPath,
    size: m.size,
    createdAt: m.createdAt,
    nextRetry: m.nextRetry,
    priority: m.priority,
    state,
    recipients,
  };
}

export const toQueueDetail = (m: WithId<QueuedMessage>) => ({
  ...toQueueItem(m),
  receivedFromIp: m.receivedFromIp,
  receivedViaPort: m.receivedViaPort,
  envId: m.envId,
  flags: Object.keys(m.flags ?? {}).sort(),
});

/** Properties read: everything the views use, never `blobId`. */
const QUEUE_PROPERTIES = [
  "createdAt",
  "envId",
  "flags",
  "nextRetry",
  "priority",
  "receivedFromIp",
  "receivedViaPort",
  "recipients",
  "returnPath",
  "size",
];

/** The queue as the views read it (the most recent window, see QUEUE_SCAN_LIMIT). */
export async function readQueue(
  request: FastifyRequest,
): Promise<{ items: WithId<QueuedMessage>[]; total: number }> {
  const admin = adminClient(request);
  return viaStalwart(async () => {
    const { ids, total } = await admin.query("x:QueuedMessage", {
      limit: QUEUE_SCAN_LIMIT,
    });
    if (ids.length === 0) return { items: [], total: total ?? 0 };
    const { list } = await admin.get("x:QueuedMessage", ids, {
      properties: QUEUE_PROPERTIES,
    });
    return {
      items: list as WithId<QueuedMessage>[],
      total: total ?? ids.length,
    };
  });
}

const idParams = z.strictObject({ id: stalwartId });
const listQuery = z.strictObject({
  state: z.enum(QUEUE_STATES).optional(),
  /** Text the sender or a recipient address must contain. */
  q: z.string().trim().min(1).max(100).optional(),
  limit: z.coerce.number().int().min(1).max(QUEUE_SCAN_LIMIT).default(100),
});
const listSchema = z.object({
  items: z.array(queueItemSchema),
  /** Entries the server holds. */
  total: z.number(),
  /** True when the server holds more entries than were read. */
  partial: z.boolean(),
});

/** JSON-pointer escape for a recipient address used as a patch key. */
const key = (address: string): string =>
  address.replaceAll("~", "~0").replaceAll("/", "~1");
const utcNow = (now: Date): string =>
  now.toISOString().replace(/\.\d{3}Z$/, "Z");

export async function queueRoutes(
  app: FastifyInstance,
  {
    db,
    actorOf,
    now = () => new Date(),
  }: {
    db: Db;
    actorOf: (request: FastifyRequest) => string | null;
    now?: () => Date;
  },
): Promise<void> {
  // Every account's outgoing mail: the super-admin's browser session only.
  applyPolicy(app, "super-admin-session");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["admin"];

  const load = async (request: FastifyRequest, id: string) => {
    const { list } = await viaStalwart(() =>
      adminClient(request).get("x:QueuedMessage", [id], {
        properties: QUEUE_PROPERTIES,
      }),
    );
    const found = list[0];
    if (!found) throw notFound("Queued message");
    return found as WithId<QueuedMessage>;
  };

  r.get(
    "/api/admin/queue",
    {
      schema: {
        tags,
        summary:
          "Outgoing queue, most urgent first, with a state and text filter",
        querystring: listQuery,
        response: { 200: listSchema, ...adminErrors },
      },
    },
    async (request) => {
      const { state, q, limit } = request.query;
      const { items, total } = await readQueue(request);
      const needle = q?.toLowerCase();
      const views = items
        .map(toQueueItem)
        .filter((m) => !state || m.state === state)
        .filter(
          (m) =>
            !needle ||
            m.returnPath.toLowerCase().includes(needle) ||
            m.recipients.some((x) => x.address.toLowerCase().includes(needle)),
        )
        .sort((a, b) =>
          (a.nextRetry ?? a.createdAt).localeCompare(
            b.nextRetry ?? b.createdAt,
          ),
        );
      return {
        items: views.slice(0, limit),
        total,
        partial: total > items.length,
      };
    },
  );

  r.get(
    "/api/admin/queue/:id",
    {
      schema: {
        tags,
        summary: "One queued message: envelope, delivery state and errors",
        params: idParams,
        response: { 200: queueDetailSchema, ...adminErrors },
      },
    },
    async (request) => toQueueDetail(await load(request, request.params.id)),
  );

  r.post(
    "/api/admin/queue/:id/retry",
    {
      schema: {
        tags,
        summary: "Retry a queued message now (audited first)",
        params: idParams,
        // No field: an empty body, or none, is accepted; anything else is not.
        body: z.strictObject({}).nullish(),
        response: { 200: queueDetailSchema, ...adminErrors },
      },
    },
    async (request) => {
      const { id } = request.params;
      const before = toQueueItem(await load(request, id));
      const due = utcNow(now());
      const patch: Record<string, unknown> = { nextRetry: due };
      for (const rcpt of before.recipients) {
        // A recipient already delivered or refused for good is left alone.
        if (rcpt.status === "Scheduled" || rcpt.status === "TemporaryFailure") {
          patch[`recipients/${key(rcpt.address)}/retryDue`] = due;
        }
      }
      await auditedCall(
        db,
        {
          actor: actorOf(request),
          action: "update",
          entity: "stalwart_queue",
          subject: id,
          cause: "retry",
          before,
        },
        () =>
          viaStalwart(() =>
            adminClient(request).set("x:QueuedMessage", {
              update: { [id]: patch },
            }),
          ),
      );
      return toQueueDetail(await load(request, id));
    },
  );

  r.delete(
    "/api/admin/queue/:id",
    {
      schema: {
        tags,
        summary: "Delete a queued message (audited first, with its envelope)",
        params: idParams,
        response: { 204: z.null(), ...adminErrors },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const snapshot = toQueueDetail(await load(request, id));
      await auditedCall(
        db,
        {
          actor: actorOf(request),
          action: "delete",
          entity: "stalwart_queue",
          subject: id,
          before: snapshot,
        },
        () =>
          viaStalwart(() =>
            adminClient(request).set("x:QueuedMessage", { destroy: [id] }),
          ),
      );
      return reply.code(204).send(null);
    },
  );
}
