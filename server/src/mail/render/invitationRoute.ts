// `GET .../messages/:messageId/invitation`: the iMIP invitation carried by one
// message of the caller's own mailbox (guard policy `own-account`), read on the
// server from its `text/calendar` part (inline or an .ics attachment).

import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../../auth/policy.ts";
import { HttpError } from "../../errors.ts";
import {
  stalwartAs,
  type StalwartAdminClient,
} from "../../stalwart/admin/index.ts";
import { JmapProtocolError } from "../../stalwart/errors.ts";
import {
  compareLocalCopy,
  MAX_ICS_BYTES,
  parseInvitation,
  type Invitation,
  type InvitationError,
  type LocalCopyState,
} from "../../calendar/icsInbound.ts";
import { listEvents } from "../../calendar/jmap.ts";
import { downloadBlob } from "../jmap/email.ts";
import {
  accountIdSchema,
  actorOf,
  errors,
  viaStalwart,
} from "../routes/mailboxes.ts";
import { verifyInvitation, type Verification } from "./invitationVerify.ts";

const idSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid id");
const AUTH_HEADER = "header:Authentication-Results:asText:all";

const timeSchema = z.object({
  utc: z.string(),
  local: z.string(),
  zone: z.string().nullable(),
});
const personSchema = z.object({
  email: z.string(),
  name: z.string().nullable(),
});

const invitationSchema = z.object({
  method: z
    .enum([
      "PUBLISH",
      "REQUEST",
      "REPLY",
      "ADD",
      "CANCEL",
      "REFRESH",
      "COUNTER",
      "DECLINECOUNTER",
    ])
    .nullable(),
  uid: z.string(),
  sequence: z.number(),
  status: z.enum(["confirmed", "tentative", "cancelled"]).nullable(),
  allDay: z.boolean(),
  start: timeSchema,
  end: timeSchema,
  summary: z.string(),
  location: z.string().nullable(),
  organizer: personSchema.nullable(),
  attendees: z.array(personSchema.extend({ partstat: z.string() })),
  recurrence: z
    .object({
      freq: z.string(),
      interval: z.number(),
      count: z.number().nullable(),
      until: z.string().nullable(),
      byDay: z.array(z.string()),
    })
    .nullable(),
  verified: z.boolean(),
  verification: z.object({
    senderMatches: z.boolean(),
    authenticated: z.boolean().nullable(),
  }),
  localCopy: z.object({
    state: z.enum(["none", "same", "older", "newer", "unknown"]),
    eventId: z.string().nullable(),
  }),
});

const answerSchema = z.object({
  invitation: invitationSchema.nullable(),
  error: z
    .enum([
      "no_invitation",
      "too_large",
      "too_many_lines",
      "too_many_attendees",
      "malformed",
      "no_event",
      "unsupported_timezone",
    ])
    .nullable()
    .describe("Why there is no invitation; null when there is one"),
});

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const partList = (v: unknown): Json[] =>
  Array.isArray(v) ? v.filter(isObject) : [];

const isCalendarPart = (p: Json): boolean =>
  /^(text\/calendar|application\/ics)\s*(;|$)/i.test(str(p.type)) ||
  /\.ics$/i.test(str(p.name));

async function fetchEmail(
  admin: StalwartAdminClient,
  accountId: string,
  id: string,
) {
  const answer = await admin.mail("Email/get", {
    accountId,
    ids: [id],
    properties: ["id", "from", "textBody", "htmlBody", "attachments"],
  });
  if (!Array.isArray(answer.list)) {
    throw new JmapProtocolError("Invalid JMAP answer: Email/get list");
  }
  return answer.list.find(isObject);
}

/**
 * The topmost Authentication-Results header (the first of the `:all` list, in
 * message order, newest first), or null when the server does not expose it. Only
 * that one is returned: the others may have been written by the sender.
 */
export async function topmostAuthenticationResults(
  admin: StalwartAdminClient,
  accountId: string,
  id: string,
): Promise<string | null> {
  try {
    const answer = await admin.mail("Email/get", {
      accountId,
      ids: [id],
      properties: [AUTH_HEADER],
    });
    const value = partList(answer.list)[0]?.[AUTH_HEADER];
    return Array.isArray(value) && typeof value[0] === "string"
      ? value[0]
      : null;
  } catch {
    return null;
  }
}

/** State of the local calendar copy; `unknown` when the calendar cannot say. */
async function localCopy(
  admin: StalwartAdminClient,
  accountId: string,
  invitation: Invitation,
): Promise<{ state: LocalCopyState | "unknown"; eventId: string | null }> {
  try {
    const { events } = await listEvents(admin, accountId, {
      uid: invitation.uid,
      position: 0,
      limit: 20,
    });
    const found = events.find((e) => e.uid === invitation.uid);
    if (!found) return { state: "none", eventId: null };
    const sequence = typeof found.sequence === "number" ? found.sequence : 0;
    return {
      state: compareLocalCopy(sequence, invitation.sequence),
      eventId: found.id,
    };
  } catch {
    return { state: "unknown", eventId: null };
  }
}

export async function readInvitation(
  admin: StalwartAdminClient,
  accountId: string,
  messageId: string,
  authservId: string | null,
): Promise<
  | undefined
  | { invitation: null; error: InvitationError | "no_invitation" }
  | {
      invitation: Invitation &
        Verification & { verification: Omit<Verification, "verified"> } & {
          localCopy: Awaited<ReturnType<typeof localCopy>>;
        };
      error: null;
    }
> {
  const email = await fetchEmail(admin, accountId, messageId);
  if (!email) return undefined;
  const part = [
    ...partList(email.textBody),
    ...partList(email.htmlBody),
    ...partList(email.attachments),
  ].find((p) => str(p.blobId) !== "" && isCalendarPart(p));
  if (!part) return { invitation: null, error: "no_invitation" };
  if (typeof part.size === "number" && part.size > MAX_ICS_BYTES) {
    return { invitation: null, error: "too_large" };
  }
  let bytes: Uint8Array;
  try {
    bytes = (await downloadBlob(admin, accountId, str(part.blobId))).bytes;
  } catch (error) {
    if (error instanceof JmapProtocolError && /larger/i.test(error.message)) {
      return { invitation: null, error: "too_large" };
    }
    throw error;
  }
  if (bytes.byteLength > MAX_ICS_BYTES) {
    return { invitation: null, error: "too_large" };
  }
  const parsed = parseInvitation(new TextDecoder("utf-8").decode(bytes));
  if (!parsed.ok) return { invitation: null, error: parsed.error };

  const from = partList(email.from).map((a) => str(a.email));
  const { verified, ...verification } = verifyInvitation(
    parsed.invitation,
    from,
    await topmostAuthenticationResults(admin, accountId, messageId),
    authservId,
  );
  return {
    invitation: {
      ...parsed.invitation,
      verified,
      verification,
      localCopy: await localCopy(admin, accountId, parsed.invitation),
    } as never,
    error: null,
  };
}

export async function invitationRoutes(
  app: FastifyInstance,
  { authservId }: { authservId: string | null },
): Promise<void> {
  applyPolicy(app, "own-account");
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    "/api/mail/accounts/:accountId/messages/:messageId/invitation",
    {
      schema: {
        tags: ["mail"],
        summary:
          "The calendar invitation (iMIP) carried by one message: method, uid, sequence, start and end in UTC with the original zone, organizer, attendees, recurrence, `verified` (organizer is the sender and DKIM or SPF passed), state of the local copy. A message with no usable invitation answers 200 with `invitation: null` and a typed `error`",
        params: z.object({ accountId: accountIdSchema, messageId: idSchema }),
        response: { 200: answerSchema, ...errors },
      },
    },
    async (request, reply) => {
      const { accountId, messageId } = request.params;
      const result = await viaStalwart(() =>
        readInvitation(
          stalwartAs(actorOf(request)),
          accountId,
          messageId,
          authservId,
        ),
      );
      if (!result) throw new HttpError(404, "Not found.");
      return reply.header("cache-control", "private, no-store").send(result);
    },
  );
}
