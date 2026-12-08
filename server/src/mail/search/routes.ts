import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../../auth/policy.ts";
import { searchWords } from "../../records/search.ts";
import { stalwartAs } from "../../stalwart/admin/index.ts";
import { actorOf, errors } from "../routes/mailboxes.ts";
import { searchEvents, searchMails } from "./hits.ts";

export const DEFAULT_LIMIT = 5;
export const MAX_LIMIT = 20;

const mailHit = z.object({
  id: z.string(),
  subject: z.string(),
  from: z.object({ name: z.string().nullable(), email: z.string() }).nullable(),
  receivedAt: z.string().nullable(),
});
const eventHit = z.object({
  id: z.string(),
  title: z.string(),
  place: z.string().nullable(),
  start: z.string(),
});
const section = z.enum(["mails", "events"]);

/**
 * Mails and events for the global search. Session only, and the account is the
 * session's own (the super-admin included): the route has no account
 * parameter, so no request can name another mailbox or calendar.
 */
export async function messagingSearchRoutes(
  app: FastifyInstance,
): Promise<void> {
  applyPolicy(app, "session-or-oauth");
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    "/api/search/messaging",
    {
      schema: {
        tags: ["views"],
        summary: "Global search: the caller's own mails and events",
        description: `Every word of q must appear (at most 8 words are used, as in /api/search). Mails match on the JMAP text filter of the caller's mailbox, events on title or place in the caller's calendars. At most limit rows each (default ${DEFAULT_LIMIT}, cap ${MAX_LIMIT}), newest first. A part that Stalwart cannot answer is empty and named in unavailable.`,
        querystring: z.object({
          q: z.string().max(200),
          limit: z.coerce
            .number()
            .int()
            .min(1)
            .max(MAX_LIMIT)
            .default(DEFAULT_LIMIT),
        }),
        response: {
          200: z.object({
            mails: z.array(mailHit),
            events: z.array(eventHit),
            unavailable: z.array(section),
          }),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header("cache-control", "private, no-store");
      const { q, limit } = request.query;
      const words = searchWords(q);
      if (words.length === 0) return { mails: [], events: [], unavailable: [] };
      const { subject: accountId } = actorOf(request);
      const admin = stalwartAs(actorOf(request));
      const [mails, events] = await Promise.allSettled([
        searchMails(admin, accountId, words, limit),
        searchEvents(admin, accountId, words, limit),
      ]);
      const unavailable: z.infer<typeof section>[] = [];
      if (mails.status === "rejected") {
        request.log.warn({ err: mails.reason }, "mail search failed");
        unavailable.push("mails");
      }
      if (events.status === "rejected") {
        request.log.warn({ err: events.reason }, "event search failed");
        unavailable.push("events");
      }
      return {
        mails: mails.status === "fulfilled" ? mails.value : [],
        events: events.status === "fulfilled" ? events.value : [],
        unavailable,
      };
    },
  );
}
