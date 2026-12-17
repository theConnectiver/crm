import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import type { Db } from "../db/open.ts";
import { errorBodySchema } from "../errors.ts";
import { requireParentInScope } from "../records/fkScope.ts";
import { stalwartAs } from "../stalwart/admin/index.ts";
import { buildAppointmentSink } from "./eventIndexWiring.ts";
import { createAppointments, type AppointmentView } from "./appointments.ts";
import { holdImip, imipHandler, IMIP_KEY } from "./imip.ts";
import { isDateOnly, isIanaZone, isUtcInstant } from "./ics.ts";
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

const when = z
  .string()
  .max(32)
  .describe(
    "UTC date-time (2026-12-01T09:00:00Z), or a YYYY-MM-DD date when allDay is true (the end date is exclusive)",
  );
const allDayField = z
  .boolean()
  .describe("All-day event: start and end are YYYY-MM-DD dates");
const calendarIdField = id.describe(
  "JMAP id of one of the organizer's own calendars; the default calendar when absent",
);
const timeZoneField = z
  .string()
  .max(64)
  .refine(isIanaZone, "Unknown time zone")
  .describe("IANA time zone of the wall time, e.g. Europe/Paris");

/** Shape of start and end for the declared kind; unchecked when allDay is absent on an update. */
function checkTimes(
  b: {
    allDay?: boolean;
    start?: string;
    end?: string;
    timeZone?: string | null;
  },
  assumed: boolean | undefined,
  ctx: z.RefinementCtx,
): void {
  const allDay = b.allDay ?? assumed;
  for (const key of ["start", "end"] as const) {
    const value = b[key];
    if (value === undefined || allDay === undefined) continue;
    const ok = allDay ? isDateOnly(value) : isUtcInstant(value);
    if (!ok) {
      ctx.addIssue({
        code: "custom",
        path: [key],
        message: allDay
          ? "Expected a YYYY-MM-DD date for an all-day event."
          : "Expected a UTC date-time, e.g. 2026-12-01T09:00:00Z.",
      });
    }
  }
  if (b.allDay === true && b.timeZone !== undefined && b.timeZone !== null) {
    ctx.addIssue({
      code: "custom",
      path: ["timeZone"],
      message: "An all-day event has no time zone.",
    });
  }
}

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
  location: z.string().max(500).nullable(),
  description: z.string().max(20_000).nullable(),
};

const createBody = z
  .object({
    title: fields.title,
    start: when,
    end: when,
    allDay: allDayField.optional(),
    calendarId: calendarIdField.optional(),
    timeZone: timeZoneField.optional(),
    location: fields.location.optional(),
    description: fields.description.optional(),
    participants: participants.default([]),
    contactId: z.number().int().positive().optional(),
    dealId: z.number().int().positive().optional(),
  })
  .strict()
  .superRefine((b, ctx) => checkTimes(b, false, ctx))
  .refine((b) => Date.parse(b.end) > Date.parse(b.start), {
    message: "The end must be after the start.",
    path: ["end"],
  });

const updateBody = z
  .object({
    title: fields.title.optional(),
    start: when.optional(),
    end: when.optional(),
    allDay: allDayField.optional(),
    calendarId: calendarIdField
      .optional()
      .describe("Only the calendar the appointment is already in is accepted"),
    timeZone: timeZoneField.nullable().optional(),
    location: fields.location.optional(),
    description: fields.description.optional(),
    participants: participants.optional(),
  })
  .strict()
  .superRefine((b, ctx) => checkTimes(b, undefined, ctx))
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
  allDay: z.boolean(),
  calendarId: z.string().nullable(),
  timeZone: z.string().nullable(),
  location: z.string().nullable(),
  description: z.string().nullable(),
  status: z.enum(["confirmed", "tentative", "cancelled"]),
  organizer: z.string(),
  invitationHeld: z
    .object({
      pendingActionId: z.number().int(),
      recipients: z.array(z.string()),
    })
    .nullable()
    .optional()
    .describe(
      "Set when outside guests were named: their iMIP invitation waits for the owner's approval",
    ),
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
  app.approvals.internal.set(
    IMIP_KEY,
    imipHandler(db, () => Date.now()),
  );
  // Outside guests: hold their iMIP send for the owner (CAL-3).
  const held = (view: AppointmentView) => ({
    ...view,
    invitationHeld: holdImip(db, app.approvals, view),
  });
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["calendar"];
  // The guard set `request.actor` before any handler runs.
  const sink = buildAppointmentSink(db, {
    warn: (m) => app.log.warn(m),
  });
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
        for (const [entity, table, id] of [
          ["contacts", "contact_refs", contactId],
          ["deals", "deals", dealId],
        ] as const) {
          if (!request.access || id == null) continue;
          const grant = request.access.grant(entity, "read");
          if (grant?.ownerIds === null) continue;
          requireParentInScope(db, table, id, grant?.ownerIds ?? []);
        }
        const created = await appointments(request).create(
          request.params.accountId,
          input,
          { contactId, dealId },
        );
        return reply.status(201).send(held(created));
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
        return held(
          await appointments(request).update(
            request.params.accountId,
            request.params.uid,
            request.body,
          ),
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
