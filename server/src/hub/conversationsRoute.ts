// Conversation list API (HUB-7). Policy `session`, like the timeline (HUB-6):
// the rows are the caller's own mail, so the user comes from the session and
// never from the URL, a token has no user, and no `accountId` is accepted.

import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import type { Db } from "../db/open.ts";
import {
  pin,
  SNOOZE_PRESETS,
  snooze,
  unpin,
  unsnooze,
} from "./conversationPrefs.ts";
import { errorBodySchema, HttpError } from "../errors.ts";
import {
  conversationThread,
  DEFAULT_LIMIT,
  listConversations,
  MAX_LIMIT,
  parseKey,
} from "./conversations.ts";
import { makeTimelineKeys } from "./timelineKeys.ts";

const errors = {
  400: errorBodySchema,
  401: errorBodySchema,
  403: errorBodySchema,
  404: errorBodySchema,
};

const cursorQuery = z
  .string()
  .max(600)
  .regex(/^[A-Za-z0-9_-]+$/)
  .optional();
const limitQuery = z.coerce.number().int().min(1).max(MAX_LIMIT).optional();
const direction = z.enum(["in", "out"]);

const conversationSchema = z.object({
  key: z.string(),
  contactId: z.number().nullable(),
  address: z.string().nullable(),
  displayName: z.string(),
  lastAt: z.number(),
  lastSubject: z.string(),
  lastDirection: direction,
  unreadCount: z.number(),
  ambiguous: z.boolean(),
  pinned: z.boolean(),
  snoozedUntil: z.number().nullable(),
});

const prefsSchema = z.object({
  pinned: z.boolean(),
  pinnedAt: z.number().nullable(),
  snoozedUntil: z.number().nullable(),
});
const toPrefs = (p: {
  pinnedAt: number | null;
  snoozedUntil: number | null;
}) => ({
  pinned: p.pinnedAt !== null,
  pinnedAt: p.pinnedAt,
  snoozedUntil:
    p.snoozedUntil !== null && p.snoozedUntil > Date.now()
      ? p.snoozedUntil
      : null,
});
const snoozeBody = z.union([
  z
    .object({ preset: z.enum(SNOOZE_PRESETS as [string, ...string[]]) })
    .strict(),
  z.object({ until: z.number().int().positive() }).strict(),
]);

const messageSchema = z.object({
  id: z.string(),
  ts: z.number(),
  threadId: z.string().nullable(),
  direction,
  mailboxRole: z.string().nullable(),
  subject: z.string(),
  hasAttachment: z.boolean(),
  senderVerified: z.boolean().nullable(),
  unread: z.boolean(),
});

export async function conversationsRoutes(
  app: FastifyInstance,
  { db, secret }: { db: Db; secret: string },
): Promise<void> {
  const keys = makeTimelineKeys(secret);
  applyPolicy(app, "session-or-oauth");
  const r = app.withTypeProvider<ZodTypeProvider>();

  const userIdOf = (request: {
    principal?: { kind: string; email?: string };
  }): number => {
    const p = request.principal;
    const row =
      p?.kind === "session" && p.email
        ? (db.prepare("select id from users where email = ?").get(p.email) as
            { id: number } | undefined)
        : undefined;
    if (!row) throw new HttpError(403, "This route needs a session.");
    return row.id;
  };

  r.get(
    "/api/mail/conversations",
    {
      schema: {
        tags: ["mail"],
        summary:
          "The caller's conversations: one row per contact and one per unknown address, newest first",
        querystring: z.object({
          q: z.string().max(100).optional(),
          unread: z
            .enum(["true", "false"])
            .transform((v) => v === "true")
            .optional(),
          snoozed: z
            .enum(["true", "false"])
            .transform((v) => v === "true")
            .optional(),
          cursor: cursorQuery,
          limit: limitQuery,
        }),
        response: {
          200: z.object({
            items: z.array(conversationSchema),
            nextCursor: z.string().nullable(),
          }),
          ...errors,
        },
      },
    },
    async (request) => {
      const userId = userIdOf(request);
      const { q, unread, snoozed, cursor, limit } = request.query;
      try {
        return listConversations(db, keys, userId, {
          q: q ?? "",
          unread: unread ?? false,
          snoozed: snoozed ?? false,
          cursor: cursor ?? null,
          limit: limit ?? DEFAULT_LIMIT,
        });
      } catch (e) {
        if (e instanceof RangeError)
          throw new HttpError(400, "Invalid cursor.");
        throw e;
      }
    },
  );

  r.get(
    "/api/mail/conversations/:key/messages",
    {
      schema: {
        tags: ["mail"],
        summary:
          "The caller's messages of one conversation, newest first (metadata only)",
        params: z.object({ key: z.string().min(1).max(500) }),
        querystring: z.object({ cursor: cursorQuery, limit: limitQuery }),
        response: {
          200: z.object({
            items: z.array(messageSchema),
            nextCursor: z.string().nullable(),
          }),
          ...errors,
        },
      },
    },
    async (request) => {
      const userId = userIdOf(request);
      const key = parseKey(request.params.key);
      if (key === null) throw new HttpError(404, "Not found.");
      const { cursor, limit } = request.query;
      try {
        const page = conversationThread(db, keys, userId, key, {
          cursor: cursor ?? null,
          limit: limit ?? DEFAULT_LIMIT,
        });
        if (page === null) throw new HttpError(404, "Not found.");
        return page;
      } catch (e) {
        if (e instanceof RangeError)
          throw new HttpError(400, "Invalid cursor.");
        throw e;
      }
    },
  );
  const keyOf = (raw: string): string => {
    if (parseKey(raw) === null) throw new HttpError(404, "Not found.");
    return raw;
  };
  const keyParams = z.object({ key: z.string().min(1).max(500) });
  const prefErrors = { ...errors, 200: prefsSchema };

  r.put(
    "/api/mail/conversations/:key/snooze",
    {
      schema: {
        tags: ["mail"],
        summary:
          "Snooze one of the caller's conversations: it leaves the list and returns at the time. Body: a preset (later_today, tomorrow, weekend, next_week, in Europe/Paris time) or until (epoch milliseconds, at most one year ahead)",
        params: keyParams,
        body: snoozeBody,
        response: prefErrors,
      },
    },
    async (request) => {
      const userId = userIdOf(request);
      const key = keyOf(request.params.key);
      try {
        return toPrefs(snooze(db, userId, key, request.body as never));
      } catch (e) {
        if (e instanceof RangeError)
          throw new HttpError(
            400,
            "The snooze time must be in the future, within a year.",
          );
        throw e;
      }
    },
  );

  r.delete(
    "/api/mail/conversations/:key/snooze",
    {
      schema: {
        tags: ["mail"],
        summary: "Wake one of the caller's snoozed conversations now",
        params: keyParams,
        response: prefErrors,
      },
    },
    async (request) =>
      toPrefs(unsnooze(db, userIdOf(request), keyOf(request.params.key))),
  );

  r.put(
    "/api/mail/conversations/:key/pin",
    {
      schema: {
        tags: ["mail"],
        summary: "Pin one of the caller's conversations on top of the list",
        params: keyParams,
        body: z.object({}).strict().nullish(),
        response: prefErrors,
      },
    },
    async (request) =>
      toPrefs(pin(db, userIdOf(request), keyOf(request.params.key))),
  );

  r.delete(
    "/api/mail/conversations/:key/pin",
    {
      schema: {
        tags: ["mail"],
        summary: "Unpin one of the caller's conversations",
        params: keyParams,
        response: prefErrors,
      },
    },
    async (request) =>
      toPrefs(unpin(db, userIdOf(request), keyOf(request.params.key))),
  );
}
