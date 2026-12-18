// Contact timeline API (HUB-6). Policy `session`: a UI session only, because
// the mail and link sources are the caller's own and a token has no user. The
// caller is the session's user, never a value from the URL.

import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import type { Db } from "../db/open.ts";
import { errorBodySchema, HttpError } from "../errors.ts";
import {
  contactTimeline,
  DEFAULT_LIMIT,
  KINDS,
  MAX_LIMIT,
  type Kind,
} from "./timeline.ts";
import { makeTimelineKeys } from "./timelineKeys.ts";

/** Owners whose e-mail is readable: all (null), or the grant's, or the caller alone. */
const ownersOf = (
  grant: { ownerIds: number[] | null } | undefined,
  userId: number,
): number[] | null => (grant ? grant.ownerIds : [userId]);

export const errors = {
  400: errorBodySchema,
  401: errorBodySchema,
  403: errorBodySchema,
  404: errorBodySchema,
};

const kindsQuery = z
  .string()
  .max(100)
  .transform((v) => (v === "" ? [] : v.split(",")))
  .pipe(z.array(z.enum(KINDS)).max(KINDS.length));

const base = { id: z.string(), ts: z.number() };
const nullableText = z.string().nullable();
export const itemSchema = z.discriminatedUnion("kind", [
  z.object({
    ...base,
    kind: z.literal("mail"),
    threadId: nullableText,
    direction: z.enum(["in", "out"]),
    mailboxRole: nullableText,
    subject: z.string(),
    hasAttachment: z.boolean(),
    senderVerified: z.boolean().nullable(),
  }),
  z.object({
    ...base,
    kind: z.literal("event"),
    end: z.number(),
    mine: z.boolean(),
    title: nullableText,
    status: z.enum(["confirmed", "tentative"]).nullable(),
    ownerEmail: nullableText,
  }),
  z.object({
    ...base,
    kind: z.literal("invitation"),
    action: z.enum(["inserted", "updated", "skipped"]),
    eventId: nullableText,
  }),
  z.object({
    ...base,
    kind: z.literal("detected"),
    action: z.enum(["inserted", "suggested"]),
    logId: z.number().nullable(),
    subject: z.string(),
    start: z.number(),
  }),
  z.object({
    ...base,
    kind: z.literal("note"),
    text: nullableText,
    status: nullableText,
    ownerEmail: nullableText,
  }),
  z.object({
    ...base,
    kind: z.literal("task"),
    text: nullableText,
    type: nullableText,
    dueDate: nullableText,
    doneDate: nullableText,
    ownerEmail: nullableText,
  }),
  z.object({
    ...base,
    kind: z.literal("deal"),
    dealId: z.number(),
    name: z.string(),
    change: z.enum(["created", "stage"]),
    fromStage: nullableText,
    toStage: nullableText,
  }),
  z.object({
    ...base,
    kind: z.literal("link"),
    accountId: z.string(),
    messageId: z.string(),
    threadId: nullableText,
    entityType: z.enum(["task", "deal", "note", "contact"]),
    entityId: z.number(),
  }),
]);

const pageSchema = z.object({
  items: z.array(itemSchema),
  nextCursor: z.string().nullable(),
});

export async function timelineRoutes(
  app: FastifyInstance,
  { db, secret }: { db: Db; secret: string },
): Promise<void> {
  // Cursors are sealed with a key derived from the session secret, so they
  // survive a restart as long as the secret does; any other cursor is a 400.
  const keys = makeTimelineKeys(secret);
  applyPolicy(app, "session-or-oauth");
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    "/api/contacts/:id/timeline",
    {
      schema: {
        tags: ["contacts"],
        summary:
          "Timeline of a contact: the caller's mails, events, notes, tasks, deals and links, newest first",
        params: z.object({ id: z.coerce.number().int().min(1) }),
        querystring: z.object({
          kinds: kindsQuery.optional(),
          cursor: z
            .string()
            .max(400)
            .regex(/^[A-Za-z0-9_-]+$/)
            .optional(),
          limit: z.coerce.number().int().min(1).max(MAX_LIMIT).optional(),
        }),
        response: {
          200: pageSchema,
          ...errors,
        },
      },
    },
    async (request) => {
      const p = request.principal;
      const user =
        p?.kind === "session" && p.email
          ? (db.prepare("select id from users where email = ?").get(p.email) as
              { id: number } | undefined)
          : undefined;
      if (!user) throw new HttpError(403, "This route needs a session.");
      const { id } = request.params;
      if (!db.prepare("select 1 from contact_refs where id = ?").get(id))
        throw new HttpError(404, "Not found.");
      const { kinds, cursor, limit } = request.query;
      try {
        // The source rows are shaped per kind in timeline.ts; the response
        // schema above is the contract and strips anything else.
        return contactTimeline(db, keys, user.id, id, {
          kinds: kinds && kinds.length > 0 ? kinds : (KINDS as readonly Kind[]),
          cursor: cursor ?? null,
          limit: limit ?? DEFAULT_LIMIT,
          emailOwners: request.access
            ? ownersOf(request.access.grant("users", "read"), user.id)
            : null,
        }) as z.infer<typeof pageSchema>;
      } catch (e) {
        if (e instanceof RangeError)
          throw new HttpError(400, "Invalid cursor.");
        throw e;
      }
    },
  );
}
