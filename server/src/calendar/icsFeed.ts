import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import { findUserByAccountId } from "../auth/users.ts";
import type { Db } from "../db/open.ts";
import { errorBodySchema, HttpError } from "../errors.ts";
import { stalwartAs, toAdminErrorEnvelope } from "../stalwart/admin/index.ts";
import { buildIcs } from "./icsSerialize.ts";
import { listEvents, type CalendarEvent } from "./jmap.ts";

// Read-only ICS feed (CA6) for a Google Calendar subscription.
//
// Management (create, status, revoke) is per account under /api/calendar, so
// the shared "own-account" policy applies. The feed itself is public: the
// secret token in its URL is the only credential, checked by the guard's
// "ics-feed-token" policy (404 for a wrong or revoked token). It serves the
// events of the account the token belongs to, never one named by the caller.

const PAGE = 200;
/** Upper bound on events in one feed, so a huge calendar cannot exhaust memory. */
const MAX_EVENTS = 5000;

const FEED_PATH = (token: string) => `/api/feeds/ics/${token}/calendar.ics`;

const errors = {
  400: errorBodySchema,
  401: errorBodySchema,
  403: errorBodySchema,
  404: errorBodySchema,
  429: errorBodySchema,
  500: errorBodySchema,
  502: errorBodySchema,
  503: errorBodySchema,
  504: errorBodySchema,
};

const accountParams = z.object({
  accountId: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid id")
    .describe("Stalwart account id"),
});

export async function icsFeedRoutes(
  app: FastifyInstance,
  { db }: { db: Db },
): Promise<void> {
  applyPolicy(app, "own-account");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["calendar"];

  /** Only an account that has a CRM user can have a feed. */
  const requireUser = (accountId: string) => {
    if (!findUserByAccountId(db, accountId)) {
      throw new HttpError(404, "Account not found.");
    }
  };

  r.get(
    "/api/calendar/accounts/:accountId/ics-feed",
    {
      schema: {
        tags,
        summary: "State of the read-only ICS feed of an account",
        description: "Never returns the token: it is shown once, at creation.",
        params: accountParams,
        response: {
          200: z.object({
            active: z.boolean(),
            createdAt: z.string().nullable(),
            lastUsedAt: z.string().nullable(),
          }),
          ...errors,
        },
      },
    },
    async (request) => {
      requireUser(request.params.accountId);
      return app.feedTokens.status(request.params.accountId);
    },
  );

  r.post(
    "/api/calendar/accounts/:accountId/ics-feed",
    {
      schema: {
        tags,
        summary: "Create the ICS feed token (replaces the previous one)",
        description:
          "`path` holds the secret token and is in this answer only: it is stored hashed. The previous token stops working at once.",
        params: accountParams,
        body: z.object({}).strict().nullish(),
        response: {
          201: z.object({ path: z.string(), createdAt: z.string() }),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      requireUser(request.params.accountId);
      const { token, createdAt } = app.feedTokens.create(
        request.params.accountId,
      );
      void reply.header("cache-control", "no-store");
      return reply.status(201).send({ path: FEED_PATH(token), createdAt });
    },
  );

  r.delete(
    "/api/calendar/accounts/:accountId/ics-feed",
    {
      schema: {
        tags,
        summary: "Revoke the ICS feed token",
        description:
          "Takes effect at once. Revoking with no token is not an error.",
        params: accountParams,
        response: { 204: z.null(), ...errors },
      },
    },
    async (request, reply) => {
      requireUser(request.params.accountId);
      app.feedTokens.revoke(request.params.accountId);
      return reply.status(204).send(null);
    },
  );

  r.get(
    "/api/feeds/ics/:token/calendar.ics",
    {
      config: { policy: "ics-feed-token" },
      schema: {
        tags,
        // No cookie and no Bearer: the token in the path is the credential.
        security: [],
        summary: "Read-only ICS feed of the events of one user",
        description:
          "Public, authenticated by the secret token in the URL. A wrong or revoked token answers 404. There is no write route.",
        params: z.object({ token: z.string().min(1).max(256) }),
        response: {
          200: z.string(),
          404: errorBodySchema,
          429: errorBodySchema,
        },
      },
    },
    async (request, reply) => {
      // The guard set the account from the token; the URL cannot name another.
      const principal = request.principal;
      if (principal?.kind !== "feed") throw new HttpError(404, "Not found.");
      const admin = stalwartAs(request.actor!);
      const events: CalendarEvent[] = [];
      try {
        for (let position = 0; events.length < MAX_EVENTS; position += PAGE) {
          const page = await listEvents(admin, principal.accountId, {
            position,
            limit: PAGE,
          });
          events.push(...page.events);
          if (page.events.length === 0 || events.length >= page.total) break;
        }
      } catch (error) {
        const { code, httpStatus } = toAdminErrorEnvelope(error).error;
        if (code === "unknown") throw error;
        request.log.warn({ code }, "ics feed failed");
        throw new HttpError(
          httpStatus,
          `The calendar is unavailable (${code}).`,
        );
      }
      return (
        reply
          .header("content-type", "text/calendar; charset=utf-8")
          .header("content-disposition", 'inline; filename="calendar.ics"')
          .header("cache-control", "private, no-store")
          // The token is in the URL: never leak it in a Referer header.
          .header("referrer-policy", "no-referrer")
          .send(buildIcs(events, Date.now()))
      );
    },
  );
}
