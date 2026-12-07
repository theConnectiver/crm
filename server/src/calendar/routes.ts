import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import type { Db } from "../db/open.ts";
import { viaStalwart } from "../admin/shared.ts";
import { listMailAccounts } from "../mail/access.ts";
import { errorBodySchema, HttpError } from "../errors.ts";
import {
  JmapMethodError,
  stalwartAs,
  toAdminErrorEnvelope,
} from "../stalwart/admin/index.ts";
import {
  calendarExists,
  createEvent,
  deleteEvent,
  getEvent,
  listCalendars,
  listEvents,
  updateEvent,
} from "./jmap.ts";

const errors = {
  400: errorBodySchema,
  401: errorBodySchema,
  403: errorBodySchema,
  404: errorBodySchema,
  422: errorBodySchema,
  429: errorBodySchema,
  500: errorBodySchema,
  502: errorBodySchema,
  503: errorBodySchema,
  504: errorBodySchema,
};

const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid id");
const account = z
  .object({ accountId: id.describe("Stalwart account id") })
  .describe("The account whose calendar is used");
const accountAndEvent = account.extend({ eventId: id });

const utc = z
  .string()
  .datetime()
  .describe("UTC date-time, e.g. 2026-12-01T09:00:00Z");
const localTime = z
  .string()
  .regex(
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/,
    "Expected YYYY-MM-DDTHH:MM:SS",
  )
  .describe("Local date-time in the event's time zone");
const duration = z
  .string()
  .regex(/^P[0-9WDTHMS.]+$/, "Expected an ISO 8601 duration, e.g. PT1H")
  .describe("ISO 8601 duration, e.g. PT1H");
const free = z.record(z.string(), z.unknown());

// Free-form JSCalendar parts are bounded: entries and serialized size.
const MAX_ENTRIES = 20;
const MAX_BYTES = 8 * 1024;
const small = (value: unknown) =>
  Buffer.byteLength(JSON.stringify(value)) <= MAX_BYTES;
const tooBig = `At most ${MAX_ENTRIES} entries and ${MAX_BYTES} bytes`;

// An event without participants: CA1 stores events, it sends no invitation
// (JMAP does not on Stalwart 1.2.1; appointments are CA4). Unknown keys,
// `participants` included, are refused.
const fields = {
  title: z.string().min(1).max(500),
  start: localTime,
  duration,
  timeZone: z.string().min(1).max(100).nullable(),
  showWithoutTime: z.boolean(),
  description: z.string().max(20_000).nullable(),
  locations: z
    .record(z.string(), free)
    .refine((v) => Object.keys(v).length <= MAX_ENTRIES && small(v), tooBig)
    .nullable(),
  recurrenceRules: z
    .array(free)
    .refine((v) => v.length <= MAX_ENTRIES && small(v), tooBig)
    .nullable(),
  status: z.enum(["confirmed", "tentative", "cancelled"]),
  privacy: z.enum(["public", "private", "secret"]),
  freeBusyStatus: z.enum(["free", "busy"]),
};

const createBody = z
  .object({
    calendarId: id.describe("Calendar that holds the event"),
    title: fields.title,
    start: fields.start,
    duration: fields.duration.optional(),
    timeZone: fields.timeZone.optional(),
    showWithoutTime: fields.showWithoutTime.optional(),
    description: fields.description.optional(),
    locations: fields.locations.optional(),
    recurrenceRules: fields.recurrenceRules.optional(),
    status: fields.status.optional(),
    privacy: fields.privacy.optional(),
    freeBusyStatus: fields.freeBusyStatus.optional(),
  })
  .strict();

const updateBody = z
  .object({
    calendarId: id.optional().describe("Move the event to this calendar"),
    title: fields.title.optional(),
    start: fields.start.optional(),
    duration: fields.duration.nullable().optional(),
    timeZone: fields.timeZone.optional(),
    showWithoutTime: fields.showWithoutTime.optional(),
    description: fields.description.optional(),
    locations: fields.locations.optional(),
    recurrenceRules: fields.recurrenceRules.optional(),
    status: fields.status.optional(),
    privacy: fields.privacy.optional(),
    freeBusyStatus: fields.freeBusyStatus.optional(),
  })
  .strict()
  .refine((b) => Object.keys(b).length > 0, "Nothing to update");

const eventQuery = z.object({
  calendarId: id.optional().describe("Only events of this calendar"),
  from: utc.optional().describe("Events that end after this UTC date-time"),
  to: utc.optional().describe("Events that start before this UTC date-time"),
  position: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

const replyBody = z
  .object({
    status: z.enum(["accepted", "tentative", "declined"]),
  })
  .strict()
  .describe("The answer of the invited person");

const item = z.record(z.string(), z.unknown());
const event = item.describe("A JSCalendar event plus id and calendarIds");

/** Turn a Stalwart failure into the answer the client sees. */
export function fail(request: FastifyRequest, error: unknown): never {
  if (error instanceof HttpError) throw error;
  if (error instanceof JmapMethodError && error.type === "accountNotFound") {
    throw new HttpError(404, "Account not found.");
  }
  const { code, httpStatus, message } = toAdminErrorEnvelope(error).error;
  if (code === "unknown") throw error; // logged by the error handler, 500
  if (httpStatus === 422) throw new HttpError(422, message);
  request.log.warn({ code }, "calendar call failed");
  throw new HttpError(httpStatus, `The calendar is unavailable (${code}).`);
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The id of the participant who has this address (`email`, else an iMIP address). */
export function participantIdOf(
  event: Record<string, unknown>,
  email: string,
): string | undefined {
  const wanted = email.toLowerCase();
  const participants = isObject(event.participants) ? event.participants : {};
  return Object.entries(participants).find(([, p]) => {
    if (!isObject(p)) return false;
    const imip = isObject(p.sendTo) ? p.sendTo.imip : undefined;
    return [
      p.email,
      typeof imip === "string" ? imip.replace(/^mailto:/i, "") : "",
    ]
      .filter((v): v is string => typeof v === "string")
      .some((v) => v.toLowerCase() === wanted);
  })?.[0];
}

/** The calendar must belong to the account of the URL, else 422. */
async function requireCalendar(
  request: FastifyRequest<{ Params: { accountId: string } }>,
  calendarId: string,
  admin: ReturnType<typeof stalwartAs>,
): Promise<void> {
  if (!(await calendarExists(admin, request.params.accountId, calendarId))) {
    throw new HttpError(422, "This calendar does not belong to the account.");
  }
}

/**
 * Calendars and events of one Stalwart account. `own-account`: a user reaches
 * their own account, the super-admin any. The guard decides; the Stalwart
 * client then acts on the account named in the URL.
 */
export async function calendarRoutes(
  app: FastifyInstance,
  { db }: { db: Db },
): Promise<void> {
  applyPolicy(app, "own-account");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["calendar"];
  // The guard set `request.actor` before any handler runs.
  const admin = (request: FastifyRequest) => stalwartAs(request.actor!);

  r.get(
    "/api/calendar/accounts",
    {
      // No :accountId in the URL: the answer is limited to what the user may reach.
      config: { policy: "session-or-oauth" },
      schema: {
        tags,
        summary: "Accounts whose calendar the user may open",
        response: {
          200: z.array(z.object({ accountId: z.string(), email: z.string() })),
          ...errors,
        },
      },
    },
    async (request) => {
      // Same source as the mailbox switcher: the super-admin gets every
      // Stalwart account, a user only their own.
      const actor = request.actor!;
      const accounts = await viaStalwart(() =>
        listMailAccounts(db, actor, () => admin(request)),
      );
      // The caller's own account comes first, the others stay sorted by e-mail.
      return [
        ...accounts.filter((x) => x.accountId === actor.subject),
        ...accounts.filter((x) => x.accountId !== actor.subject),
      ];
    },
  );

  r.get(
    "/api/calendar/accounts/:accountId/calendars",
    {
      schema: {
        tags,
        summary: "List the calendars of an account",
        params: account,
        response: { 200: z.array(item), ...errors },
      },
    },
    async (request) => {
      try {
        return await listCalendars(admin(request), request.params.accountId);
      } catch (error) {
        return fail(request, error);
      }
    },
  );

  r.get(
    "/api/calendar/accounts/:accountId/events",
    {
      schema: {
        tags,
        summary: "List events of an account, by start time",
        params: account,
        querystring: eventQuery,
        response: {
          200: z.object({
            events: z.array(event),
            total: z.number().int(),
            position: z.number().int(),
          }),
          ...errors,
        },
      },
    },
    async (request) => {
      const { calendarId, from, to, position, limit } = request.query;
      if (
        from !== undefined &&
        to !== undefined &&
        Date.parse(from) > Date.parse(to)
      ) {
        throw new HttpError(400, "`from` must not be after `to`.");
      }
      try {
        return await listEvents(admin(request), request.params.accountId, {
          calendarId,
          after: from,
          before: to,
          position,
          limit,
        });
      } catch (error) {
        return fail(request, error);
      }
    },
  );

  r.get(
    "/api/calendar/accounts/:accountId/events/:eventId",
    {
      schema: {
        tags,
        summary: "Read one event",
        params: accountAndEvent,
        response: { 200: event, ...errors },
      },
    },
    async (request) => {
      try {
        const found = await getEvent(
          admin(request),
          request.params.accountId,
          request.params.eventId,
        );
        if (!found) throw new HttpError(404, "Event not found.");
        return found;
      } catch (error) {
        return fail(request, error);
      }
    },
  );

  r.post(
    "/api/calendar/accounts/:accountId/events",
    {
      schema: {
        tags,
        summary: "Create an event (stored, no invitation is sent)",
        params: account,
        body: createBody,
        response: { 201: event, ...errors },
      },
    },
    async (request, reply) => {
      const { calendarId, ...rest } = request.body;
      try {
        await requireCalendar(request, calendarId, admin(request));
        const created = await createEvent(
          admin(request),
          request.params.accountId,
          { "@type": "Event", ...rest, calendarIds: { [calendarId]: true } },
        );
        return reply.status(201).send(created);
      } catch (error) {
        return fail(request, error);
      }
    },
  );

  r.patch(
    "/api/calendar/accounts/:accountId/events/:eventId",
    {
      schema: {
        tags,
        summary: "Change an event; a null value clears the field",
        params: accountAndEvent,
        body: updateBody,
        response: { 200: event, ...errors },
      },
    },
    async (request) => {
      const { calendarId, ...rest } = request.body;
      const patch =
        calendarId === undefined
          ? rest
          : { ...rest, calendarIds: { [calendarId]: true } };
      try {
        if (calendarId !== undefined) {
          await requireCalendar(request, calendarId, admin(request));
        }
        const changed = await updateEvent(
          admin(request),
          request.params.accountId,
          request.params.eventId,
          patch,
        );
        if (!changed) throw new HttpError(404, "Event not found.");
        return changed;
      } catch (error) {
        return fail(request, error);
      }
    },
  );

  r.post(
    "/api/calendar/accounts/:accountId/events/:eventId/reply",
    {
      schema: {
        tags,
        summary:
          "Answer an invitation (accepted, tentative or declined) in the account's own copy of the event",
        params: accountAndEvent,
        body: replyBody,
        response: { 200: event, ...errors },
      },
    },
    async (request) => {
      const { accountId, eventId } = request.params;
      try {
        // The e-mail comes from the same source as the account list, looked
        // up by the URL's accountId only (never from the request body).
        const actor = request.actor!;
        const accounts = await viaStalwart(() =>
          listMailAccounts(db, actor, () => admin(request)),
        );
        const account = accounts.find((x) => x.accountId === accountId);
        if (!account) throw new HttpError(404, "Account not found.");
        const found = await getEvent(admin(request), accountId, eventId);
        if (!found) throw new HttpError(404, "Event not found.");
        const participantId = participantIdOf(found, account.email);
        if (participantId === undefined) {
          throw new HttpError(
            422,
            "This account is not invited to this event.",
          );
        }
        // JSON pointer escaping (RFC 6901) of the participant id.
        const pointer = participantId.replace(/~/g, "~0").replace(/\//g, "~1");
        const changed = await updateEvent(
          admin(request),
          accountId,
          eventId,
          {
            [`participants/${pointer}/participationStatus`]:
              request.body.status,
          },
          { sendSchedulingMessages: true },
        );
        if (!changed) throw new HttpError(404, "Event not found.");
        return changed;
      } catch (error) {
        return fail(request, error);
      }
    },
  );

  r.delete(
    "/api/calendar/accounts/:accountId/events/:eventId",
    {
      schema: {
        tags,
        summary: "Delete an event",
        params: accountAndEvent,
        response: { 204: z.null(), ...errors },
      },
    },
    async (request, reply) => {
      try {
        const gone = await deleteEvent(
          admin(request),
          request.params.accountId,
          request.params.eventId,
        );
        if (!gone) throw new HttpError(404, "Event not found.");
        return reply.status(204).send(null);
      } catch (error) {
        return fail(request, error);
      }
    },
  );
}
