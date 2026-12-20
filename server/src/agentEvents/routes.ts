// AI-1: the agent events feed route, behind the MCP tool wait_for_events.
// GET /api/agent-events long-polls: it answers at once when events are pending,
// otherwise it re-scans until new events arrive or the bounded wait ends (max
// 60 s). The guard (policy session-or-oauth) authenticates the caller; this
// route then filters every event by the caller's own rights (feed.ts), so an
// agent only ever sees what its user may read and its token scopes cover.

import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import type { Db } from "../db/open.ts";
import { HttpError, errorBodySchema } from "../errors.ts";
import {
  currentCursor,
  scanEvents,
  type FeedEvent,
  type FeedReader,
} from "./feed.ts";

/** The bounded wait of one long-poll call, in seconds. */
export const MAX_WAIT_SECONDS = 60;
/** Between two scans while waiting: short enough to feel instant, long enough to be cheap. */
const SCAN_INTERVAL_MS = 200;

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

const recordEventSchema = z.object({
  id: z.number().int(),
  at: z.string(),
  kind: z.literal("record"),
  entity: z.string(),
  recordId: z.number().int(),
  action: z.enum(["create", "update"]),
});

const mailEventSchema = z.object({
  id: z.number().int(),
  at: z.string(),
  kind: z.literal("mail"),
  emailId: z.string(),
  subject: z.string(),
  from: z.string(),
  receivedAt: z.string(),
});

const approvalEventSchema = z.object({
  id: z.number().int(),
  at: z.string(),
  kind: z.literal("approval"),
  approvalId: z.number().int(),
  decision: z.enum(["approved", "rejected"]),
  outcome: z.enum(["executed", "failed"]).optional(),
  resultStatus: z.number().int().optional(),
  resultBody: z.unknown().optional(),
});

const eventSchema = z.discriminatedUnion("kind", [
  recordEventSchema,
  mailEventSchema,
  approvalEventSchema,
]);

export async function agentEventRoutes(
  app: FastifyInstance,
  { db }: { db: Db },
): Promise<void> {
  applyPolicy(app, "session-or-oauth");
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    "/api/agent-events",
    {
      schema: {
        operationId: "agent_events_wait",
        tags: ["agent-events"],
        summary:
          "Long-poll the agent events feed: new mail, record changes, resolved approvals",
        querystring: z.strictObject({
          cursor: z
            .string()
            .optional()
            .describe(
              "The nextCursor of a previous call. Without it, only events that happen from now on are returned.",
            ),
          wait_seconds: z.coerce
            .number()
            .int()
            .min(0)
            .max(MAX_WAIT_SECONDS)
            .default(30)
            .describe(
              "How long to wait for new events when none are pending, in seconds (0 to 60, default 30). Answers at once when events are pending.",
            ),
          limit: z.coerce
            .number()
            .int()
            .min(1)
            .max(100)
            .default(50)
            .describe("Maximum events to return (default 50)."),
        }),
        response: {
          200: z.object({
            events: z.array(eventSchema),
            nextCursor: z
              .string()
              .describe(
                "Pass it as cursor on the next call to get only what is new.",
              ),
          }),
          400: errorBodySchema,
          401: errorBodySchema,
          403: errorBodySchema,
        },
      },
    },
    async (request) => {
      const access = request.access;
      const principal = request.principal;
      if (!access || !principal || principal.kind !== "session") {
        throw new HttpError(403, "This feed needs a signed-in user.");
      }
      const reader: FeedReader = {
        userId: access.userId,
        access,
        scopes: principal.oauth ? principal.oauth.scopes : null,
      };
      const { cursor, wait_seconds, limit } = request.query;
      let after: number;
      if (cursor === undefined) {
        after = currentCursor(db);
      } else {
        if (!/^\d+$/.test(cursor)) {
          throw new HttpError(
            400,
            "cursor must be the nextCursor of a previous call.",
          );
        }
        after = Number(cursor);
      }
      // Real time, not the app clock: a wait must end even when a test freezes time.
      const deadline = Date.now() + wait_seconds * 1000;
      for (;;) {
        const page: { events: FeedEvent[]; lastId: number } = scanEvents(
          db,
          reader,
          after,
          limit,
        );
        after = page.lastId;
        if (page.events.length > 0 || Date.now() >= deadline) {
          return { events: page.events, nextCursor: String(after) };
        }
        await sleep(Math.min(SCAN_INTERVAL_MS, deadline - Date.now()));
      }
    },
  );
}
