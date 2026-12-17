import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import { findUserByAccountId } from "../auth/users.ts";
import type { Db } from "../db/open.ts";
import { errorBodySchema, HttpError } from "../errors.ts";
import { writeAudit } from "../audit.ts";
import { actorOf } from "../auth/guard.ts";
import { createRateLimiter } from "../security/rate-limit.ts";
import { stalwartAs } from "../stalwart/admin/index.ts";
import { buildAppointmentSink } from "./eventIndexWiring.ts";
import { createBooking } from "./booking.ts";
import { fail } from "./routes.ts";

// CAL-2. Management is per account under /api/calendar ("own-account"). The
// public routes live under /api/booking/:token: the secret token in the URL is
// the only credential ("booking-token" policy, 404 for a wrong or revoked one).
// They expose free slots only, and book through the appointments CalDAV path.

const errors = {
  400: errorBodySchema,
  401: errorBodySchema,
  403: errorBodySchema,
  404: errorBodySchema,
  409: errorBodySchema,
  422: errorBodySchema,
  429: errorBodySchema,
  500: errorBodySchema,
  502: errorBodySchema,
  503: errorBodySchema,
  504: errorBodySchema,
};

const accountParams = z.object({
  accountId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid id"),
});
const tokenParams = z.object({ token: z.string().min(1).max(256) });
const slot = z.object({ start: z.string(), end: z.string() });
const linkPath = (token: string) => `/book/${token}`;

export async function bookingRoutes(
  app: FastifyInstance,
  { db, now }: { db: Db; now: () => number },
): Promise<void> {
  applyPolicy(app, "own-account");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["calendar"];
  const sink = buildAppointmentSink(db, {
    warn: (m) => app.log.warn(m),
  });
  const booking = (accountActor: Parameters<typeof stalwartAs>[0]) =>
    createBooking({ db, admin: stalwartAs(accountActor), now, sink });
  // Per client address, on top of the global limit: browsing and booking.
  const reads = createRateLimiter({ max: 30, windowMs: 60_000, now });
  const writes = createRateLimiter({ max: 5, windowMs: 60_000, now });
  const limit = (limiter: ReturnType<typeof createRateLimiter>, ip: string) => {
    const { allowed, retryAfterSeconds } = limiter.hit(ip);
    if (!allowed) {
      throw new HttpError(
        429,
        `Too many requests. Try again in ${retryAfterSeconds} s.`,
      );
    }
  };
  const requireUser = (accountId: string) => {
    if (!findUserByAccountId(db, accountId)) {
      throw new HttpError(404, "Account not found.");
    }
  };

  r.get(
    "/api/calendar/accounts/:accountId/booking-link",
    {
      schema: {
        tags,
        summary: "State of the public booking link of an account",
        description: "Never returns the token: it is shown once, at creation.",
        params: accountParams,
        response: {
          200: z.object({
            active: z.boolean(),
            title: z.string().nullable(),
            durationMinutes: z.number().nullable(),
            createdAt: z.string().nullable(),
          }),
          ...errors,
        },
      },
    },
    async (request) => {
      requireUser(request.params.accountId);
      const link = app.bookingTokens.status(request.params.accountId);
      return {
        active: link !== undefined,
        title: link?.title ?? null,
        durationMinutes: link?.durationMinutes ?? null,
        createdAt: link?.createdAt ?? null,
      };
    },
  );

  r.post(
    "/api/calendar/accounts/:accountId/booking-link",
    {
      schema: {
        tags,
        summary: "Create the public booking link (replaces the previous one)",
        description:
          "`path` holds the secret token and is in this answer only: it is stored hashed. The previous link stops working at once.",
        params: accountParams,
        body: z
          .object({
            title: z.string().trim().min(1).max(100).optional(),
            durationMinutes: z.number().int().min(15).max(120).optional(),
          })
          .strict()
          .nullish(),
        response: {
          201: z.object({ path: z.string(), createdAt: z.string() }),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      const { accountId } = request.params;
      requireUser(accountId);
      const { token, link } = app.bookingTokens.create(accountId, {
        title: request.body?.title ?? "Appointment",
        durationMinutes: request.body?.durationMinutes ?? 30,
      });
      writeAudit(db, {
        actor: actorOf(request),
        action: "create",
        entity: "booking_link",
        recordId: link.id,
        after: { accountId, title: link.title },
      });
      void reply.header("cache-control", "no-store");
      return reply
        .status(201)
        .send({ path: linkPath(token), createdAt: link.createdAt });
    },
  );

  r.delete(
    "/api/calendar/accounts/:accountId/booking-link",
    {
      schema: {
        tags,
        summary: "Revoke the public booking link",
        description:
          "Takes effect at once. Revoking with no link is not an error.",
        params: accountParams,
        response: { 204: z.null(), ...errors },
      },
    },
    async (request, reply) => {
      const { accountId } = request.params;
      requireUser(accountId);
      const live = app.bookingTokens.status(accountId);
      app.bookingTokens.revoke(accountId);
      if (live) {
        writeAudit(db, {
          actor: actorOf(request),
          action: "delete",
          entity: "booking_link",
          recordId: live.id,
        });
      }
      return reply.status(204).send(null);
    },
  );

  r.get(
    "/api/booking/:token",
    {
      config: { policy: "booking-token" },
      schema: {
        tags,
        security: [],
        summary: "Free slots of a public booking link",
        description:
          "Public, authenticated by the secret token in the URL (404 when wrong or revoked). Free slots only: no event title or attendee is ever exposed.",
        params: tokenParams,
        response: {
          200: z.object({
            title: z.string(),
            durationMinutes: z.number(),
            timeZone: z.string(),
            slots: z.array(slot),
          }),
          ...errors,
        },
      },
    },
    async (request) => {
      limit(reads, request.ip);
      const link = app.bookingTokens.verify(request.params.token);
      if (!link) throw new HttpError(404, "Not found.");
      try {
        const slots = await booking(request.actor!).free(link);
        return {
          title: link.title,
          durationMinutes: link.durationMinutes,
          timeZone: "Europe/Paris",
          slots,
        };
      } catch (error) {
        return fail(request, error);
      }
    },
  );

  r.post(
    "/api/booking/:token/book",
    {
      config: { policy: "booking-token" },
      schema: {
        tags,
        security: [],
        summary: "Book a free slot through a public booking link",
        description:
          "Public, authenticated by the secret token in the URL. A slot that is taken or not offered is refused (409 / 422).",
        params: tokenParams,
        body: z
          .object({
            start: z.string().datetime(),
            name: z.string().trim().min(1).max(100),
            email: z.string().trim().toLowerCase().email().max(254),
          })
          .strict(),
        response: { 201: slot, ...errors },
      },
    },
    async (request, reply) => {
      limit(writes, request.ip);
      const link = app.bookingTokens.verify(request.params.token);
      if (!link) throw new HttpError(404, "Not found.");
      try {
        const booked = await booking(request.actor!).book(link, request.body);
        return reply.status(201).send(booked);
      } catch (error) {
        return fail(request, error);
      }
    },
  );
}
