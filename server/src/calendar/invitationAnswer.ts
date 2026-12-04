// `POST .../messages/:messageId/invitation/answer` (INT-2, D-I5): the user's own
// answer to an iMIP invitation of their mailbox. Adds the event to the user's
// calendar when it is missing, then sets the user's participation status with
// `sendSchedulingMessages: true`, so Stalwart sends the REPLY to the organizer.
// A tap is a user gesture: an unverified invitation may be answered too (the
// card warns); only automatic insertion needs `verified` (INT-3).

import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import type { Db } from "../db/open.ts";
import { HttpError } from "../errors.ts";
import { viaStalwart } from "../admin/shared.ts";
import { listMailAccounts } from "../mail/access.ts";
import { readInvitation } from "../mail/render/invitationRoute.ts";
import { errors } from "../mail/routes/mailboxes.ts";
import { stalwartAs } from "../stalwart/admin/index.ts";
import type { Invitation } from "./icsInbound.ts";
import { createEvent, getEvent, listCalendars, updateEvent } from "./jmap.ts";
import { fail, participantIdOf } from "./routes.ts";

type Json = Record<string, unknown>;

const isZone = (zone: string): boolean => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
};

const isoDuration = (ms: number): string => {
  const seconds = Math.max(0, Math.round(ms / 1000));
  return seconds % 86_400 === 0 && seconds > 0
    ? `P${seconds / 86_400}D`
    : `PT${seconds}S`;
};

/** The JSCalendar fields of an invitation (time, title, place, status, series). */
export function eventFields(inv: Invitation): Json {
  const span = Date.parse(inv.end.utc) - Date.parse(inv.start.utc);
  const zoned =
    !inv.allDay && inv.start.zone !== null && isZone(inv.start.zone);
  const floating = !inv.allDay && inv.start.zone === null;
  const fields: Json = {
    "@type": "Event",
    title: inv.summary || "(sans titre)",
    start: inv.allDay
      ? `${inv.start.local.slice(0, 10)}T00:00:00`
      : zoned || floating
        ? inv.start.local
        : inv.start.utc.replace(/Z$/, ""),
    timeZone: inv.allDay || floating ? null : zoned ? inv.start.zone : "UTC",
    showWithoutTime: inv.allDay,
    duration: isoDuration(span),
    status: inv.status ?? "confirmed",
    sequence: inv.sequence,
    locations: inv.location
      ? { l1: { "@type": "Location", name: inv.location } }
      : null,
    recurrenceRules: inv.recurrence
      ? [
          {
            "@type": "RecurrenceRule",
            frequency: inv.recurrence.freq.toLowerCase(),
            interval: inv.recurrence.interval,
            ...(inv.recurrence.count !== null
              ? { count: inv.recurrence.count }
              : {}),
            ...(inv.recurrence.until
              ? { until: inv.recurrence.until.replace(/Z$/, "") }
              : {}),
            ...(inv.recurrence.byDay.length > 0
              ? {
                  byDay: inv.recurrence.byDay.map((d) => ({
                    "@type": "NDay",
                    day: d.toLowerCase(),
                  })),
                }
              : {}),
          },
        ]
      : null,
  };
  return fields;
}

function newEvent(inv: Invitation, calendarId: string): Json {
  const participants: Json = {};
  const organizer = inv.organizer;
  if (organizer) {
    participants.organizer = {
      "@type": "Participant",
      name: organizer.name ?? undefined,
      email: organizer.email,
      sendTo: { imip: `mailto:${organizer.email}` },
      roles: { owner: true },
      participationStatus: "accepted",
    };
  }
  inv.attendees.forEach((a, i) => {
    if (a.email === organizer?.email) return;
    participants[`p${i}`] = {
      "@type": "Participant",
      name: a.name ?? undefined,
      email: a.email,
      sendTo: { imip: `mailto:${a.email}` },
      roles: { attendee: true },
      // Nobody else's answer is ours to claim; the user's own is set after.
      participationStatus: "needs-action",
    };
  });
  return {
    ...eventFields(inv),
    uid: inv.uid,
    calendarIds: { [calendarId]: true },
    ...(organizer ? { replyTo: { imip: `mailto:${organizer.email}` } } : {}),
    participants,
  };
}

/** The invitation organizer is the owner of the stored event. */
function sameOrganizer(event: object, inv: Invitation) {
  const wanted = inv.organizer?.email.toLowerCase();
  if (!wanted) return false;
  const all = Object.values(
    ((event as Json).participants ?? {}) as Record<string, Json>,
  );
  return all.some((p) => {
    const roles = p.roles as Record<string, boolean> | undefined;
    return roles?.owner === true && String(p.email).toLowerCase() === wanted;
  });
}

const params = z.object({
  accountId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  messageId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
});
const body = z
  .object({ status: z.enum(["accepted", "tentative", "declined"]) })
  .strict();
const answer = z.object({
  eventId: z.string(),
  created: z.boolean(),
  previousStatus: z.string().nullable(),
  status: z.enum(["accepted", "tentative", "declined"]),
  /** False when no scheduling message was sent (sender not verified). */
  replied: z.boolean(),
});

export async function invitationAnswerRoutes(
  app: FastifyInstance,
  { db, authservId }: { db: Db; authservId: string | null },
): Promise<void> {
  applyPolicy(app, "own-account");
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post(
    "/api/mail/accounts/:accountId/messages/:messageId/invitation/answer",
    {
      schema: {
        tags: ["mail"],
        summary:
          "Answer the iMIP invitation of a message (accepted, tentative or declined): adds the event to the account's calendar when missing and sends the REPLY to the organizer. Answering again changes the answer",
        params,
        body,
        response: { 200: answer, ...errors, 422: errors[404] },
      },
    },
    async (request, reply) => {
      const { accountId, messageId } = request.params;
      const { status } = request.body;
      const actor = request.actor!;
      const admin = stalwartAs(actor);
      try {
        const accounts = await viaStalwart(() =>
          listMailAccounts(db, actor, () => admin),
        );
        const mine = accounts.find((x) => x.accountId === accountId);
        if (!mine) throw new HttpError(404, "Not found.");
        const read = await viaStalwart(() =>
          readInvitation(admin, accountId, messageId, authservId),
        );
        if (!read) throw new HttpError(404, "Not found.");
        const inv = read.invitation;
        if (!inv || inv.method !== "REQUEST") {
          throw new HttpError(
            422,
            "This message holds no invitation to answer.",
          );
        }
        const wanted = mine.email.toLowerCase();
        if (!inv.attendees.some((a) => a.email.toLowerCase() === wanted)) {
          throw new HttpError(
            422,
            "This account is not invited to this event.",
          );
        }

        // A REPLY goes out, and a stored event is updated, only for a sender
        // we trust: verified, or the organizer is the From address.
        const trusted = inv.verified || inv.verification.senderMatches;
        let event = inv.localCopy.eventId
          ? await getEvent(admin, accountId, inv.localCopy.eventId)
          : undefined;
        let created = false;
        if (!event) {
          const calendars = await listCalendars(admin, accountId);
          const target =
            calendars.find((c) => c.isDefault === true) ?? calendars[0];
          if (!target) throw new HttpError(422, "No calendar available.");
          event = await createEvent(admin, accountId, newEvent(inv, target.id));
          created = true;
        } else if (
          inv.localCopy.state === "older" &&
          trusted &&
          sameOrganizer(event, inv)
        ) {
          event =
            (await updateEvent(admin, accountId, event.id, eventFields(inv))) ??
            event;
        }
        const participantId = participantIdOf(event, mine.email);
        if (participantId === undefined) {
          throw new HttpError(
            422,
            "This account is not invited to this event.",
          );
        }
        const participants = event.participants as Record<string, Json>;
        const previous = participants[participantId]?.participationStatus;
        const pointer = participantId.replace(/~/g, "~0").replace(/\//g, "~1");
        const changed = await updateEvent(
          admin,
          accountId,
          event.id,
          { [`participants/${pointer}/participationStatus`]: status },
          trusted ? { sendSchedulingMessages: true } : {},
        );
        if (!changed) throw new HttpError(404, "Event not found.");
        return reply.header("cache-control", "private, no-store").send({
          eventId: event.id,
          created,
          previousStatus: created
            ? null
            : typeof previous === "string"
              ? previous
              : null,
          status,
          replied: trusted,
        });
      } catch (error) {
        return fail(request, error);
      }
    },
  );
}
