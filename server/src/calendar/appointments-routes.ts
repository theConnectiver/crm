import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import type { Db } from "../db/open.ts";
import { errorBodySchema } from "../errors.ts";
import { stalwartAs } from "../stalwart/admin/index.ts";
import { buildAppointmentSink } from "./eventIndexWiring.ts";
import { createAppointments } from "./appointments.ts";
import { fail } from "./routes.ts";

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

const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid id");
const account = z
  .object({ accountId: id.describe("Stalwart id of the organizer's account") })
  .describe("The organizer: the calendar the appointment is written in");
const accountAndUid = account.extend({
  uid: z.string().regex(/^[A-Za-z0-9._@-]{1,128}$/, "Invalid appointment uid"),
});

const utc = z
  .string()
  .datetime()
  .describe("UTC date-time, e.g. 2026-12-01T09:00:00Z");
const participant = z
  .object({
    email: z.string().email().max(254),
    name: z.string().max(200).nullable().optional(),
  })
  .strict();
const participants = z
  .array(participant)
  .max(50)
  .describe(
    "Invited people, internal accounts and outside addresses alike. The organizer and duplicates are ignored.",
  );
const fields = {
  title: z.string().trim().min(1).max(500),
  start: utc,
  end: utc,
  location: z.string().max(500).nullable(),
  description: z.string().max(20_000).nullable(),
};

const createBody = z
  .object({
    title: fields.title,
    start: fields.start,
    end: fields.end,
    location: fields.location.optional(),
    description: fields.description.optional(),
    participants: participants.default([]),
    contactId: z.number().int().positive().optional(),
    dealId: z.number().int().positive().optional(),
  })
  .strict()
  .refine((b) => Date.parse(b.end) > Date.parse(b.start), {
    message: "The end must be after the start.",
    path: ["end"],
  });

const updateBody = z
  .object({
    title: fields.title.optional(),
    start: fields.start.optional(),
    end: fields.end.optional(),
    location: fields.location.optional(),
    description: fields.description.optional(),
    participants: participants.optional(),
  })
  .strict()
  .refine((b) => Object.keys(b).length > 0, "Nothing to update");

const listQuery = z.object({
  contactId: z.coerce.number().int().positive().optional(),
  dealId: z.coerce.number().int().positive().optional(),
});

const appointment = z.object({
  uid: z.string(),
  accountId: z.string(),
  contactId: z.number().int().nullable(),
  dealId: z.number().int().nullable(),
  title: z.string(),
  start: z.string(),
  end: z.string(),
  location: z.string().nullable(),
  description: z.string().nullable(),
  status: z.enum(["confirmed", "tentative", "cancelled"]),
  organizer: z.string(),
  participants: z.array(
    z.object({
      email: z.string(),
      name: z.string().nullable(),
      status: z.enum(["accepted", "declined", "tentative", "needs-action"]),
      internal: z.boolean(),
    }),
  ),
});

/**
 * Appointments written in the organizer's calendar by CalDAV (ADR-013). Same
 * `own-account` rule as the other calendar routes: the guard keeps a user on
 * their own account, the super-admin may name any.
 */
export async function appointmentRoutes(
  app: FastifyInstance,
  { db }: { db: Db },
): Promise<void> {
  applyPolicy(app, "own-account");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["calendar"];
  // The guard set `request.actor` before any handler runs.
  const sink = buildAppointmentSink(db);
  const appointments = (request: FastifyRequest) =>
    createAppointments(db, stalwartAs(request.actor!), sink);

  r.post(
    "/api/calendar/accounts/:accountId/appointments",
    {
      schema: {
        tags,
        summary:
          "Create an appointment in the organizer's calendar (Stalwart invites the participants it hosts)",
        params: account,
        body: createBody,
        response: { 201: appointment, ...errors },
      },
    },
    async (request, reply) => {
      const { contactId, dealId, ...input } = request.body;
      try {
        const created = await appointments(request).create(
          request.params.accountId,
          input,
          { contactId, dealId },
        );
        return reply.status(201).send(created);
      } catch (error) {
        return fail(request, error);
      }
    },
  );

  r.get(
    "/api/calendar/accounts/:accountId/appointments",
    {
      schema: {
        tags,
        summary: "List the organizer's appointments, by contact or deal",
        params: account,
        querystring: listQuery,
        response: { 200: z.array(appointment), ...errors },
      },
    },
    async (request) => {
      try {
        return await appointments(request).list(
          request.params.accountId,
          request.query,
        );
      } catch (error) {
        return fail(request, error);
      }
    },
  );

  r.get(
    "/api/calendar/accounts/:accountId/appointments/:uid",
    {
      schema: {
        tags,
        summary: "Read an appointment with the status of each participant",
        params: accountAndUid,
        response: { 200: appointment, ...errors },
      },
    },
    async (request) => {
      try {
        return await appointments(request).get(
          request.params.accountId,
          request.params.uid,
        );
      } catch (error) {
        return fail(request, error);
      }
    },
  );

  r.patch(
    "/api/calendar/accounts/:accountId/appointments/:uid",
    {
      schema: {
        tags,
        summary:
          "Change an appointment; `participants` replaces the whole list of invited people",
        params: accountAndUid,
        body: updateBody,
        response: { 200: appointment, ...errors },
      },
    },
    async (request) => {
      try {
        return await appointments(request).update(
          request.params.accountId,
          request.params.uid,
          request.body,
        );
      } catch (error) {
        return fail(request, error);
      }
    },
  );

  r.post(
    "/api/calendar/accounts/:accountId/appointments/:uid/cancel",
    {
      schema: {
        tags,
        summary:
          "Cancel an appointment: the event is marked cancelled for the participants",
        params: accountAndUid,
        body: z.object({}).nullish(),
        response: { 200: appointment, ...errors },
      },
    },
    async (request) => {
      try {
        return await appointments(request).cancel(
          request.params.accountId,
          request.params.uid,
        );
      } catch (error) {
        return fail(request, error);
      }
    },
  );
}
