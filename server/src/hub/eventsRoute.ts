// The SSE channel (HUB-13). Policy `session`: a UI session only, because the
// events are about the caller's own mailbox and a token has no user. The user
// comes from the session, never from the URL. The stream is re-checked on every
// heartbeat: a disabled user or an ended session loses it within one period.

import type { OutgoingHttpHeaders } from "node:http";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import { SESSION_COOKIE, readCookie } from "../auth/session.ts";
import type { Db } from "../db/open.ts";
import { errorBodySchema, HttpError } from "../errors.ts";
import type { FeedSubscribers } from "../mail/feed/feedSubscribers.ts";
import { dataContentSecurityPolicy } from "../security/headers.ts";
import {
  createEventBus,
  MAX_CONNECTIONS_PER_USER,
  type EventBus,
} from "./eventBus.ts";
import { subscribeMailEvents } from "./events.ts";

/** A comment line every 25 s keeps proxies open and drives the liveness check. */
export const HEARTBEAT_MS = 25_000;
/** Reconnect delay suggested to the browser. */
const RETRY_MS = 3_000;

const errors = {
  401: errorBodySchema,
  403: errorBodySchema,
};

export async function eventsRoutes(
  app: FastifyInstance,
  {
    db,
    subscribers,
    heartbeatMs = HEARTBEAT_MS,
    maxPerUser = MAX_CONNECTIONS_PER_USER,
    bus: sharedBus,
  }: {
    db: Db;
    subscribers: FeedSubscribers;
    heartbeatMs?: number;
    maxPerUser?: number;
    /** A bus shared with other publishers (the notification center, CAL-5). */
    bus?: EventBus;
  },
): Promise<void> {
  applyPolicy(app, "session");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const bus =
    sharedBus ?? createEventBus(maxPerUser, { warn: (m) => app.log.warn(m) });
  const unsubscribe = subscribeMailEvents(subscribers, db, bus);
  // Open streams would keep the server from closing: end them in `preClose`,
  // which runs before the server stops accepting and waits for connections.
  app.addHook("preClose", async () => {
    unsubscribe();
    bus.closeAll();
  });

  r.get(
    "/api/events",
    {
      schema: {
        tags: ["mail"],
        summary:
          "Server-sent events for the caller: `mail.changed` with contact ids only",
        response: {
          200: z
            .string()
            .describe("text/event-stream; frames carry ids, never content"),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      const p = request.principal;
      const token = readCookie(request.headers.cookie, SESSION_COOKIE);
      const row =
        p?.kind === "session"
          ? (db.prepare("select id from users where email = ?").get(p.email) as
              { id: number } | undefined)
          : undefined;
      if (p?.kind !== "session" || !row || token === undefined) {
        throw new HttpError(403, "This route needs a session.");
      }
      const userId = row.id;
      const subject = p.subject;
      // Read-only checks: `sessions.touch` would slide the idle window forever.
      const isLive = (): boolean => {
        const user = db
          .prepare("select disabled_at from users where id = ?")
          .get(userId) as { disabled_at: number | null } | undefined;
        return (
          user !== undefined &&
          user.disabled_at === null &&
          app.sessions.listFor(subject, token).some((s) => s.current)
        );
      };

      reply.hijack();
      const raw = reply.raw;
      raw.writeHead(200, {
        ...(reply.getHeaders() as OutgoingHttpHeaders),
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-store",
        "x-accel-buffering": "no",
        "content-security-policy": dataContentSecurityPolicy,
      });
      raw.write(`retry: ${RETRY_MS}\n: connected\n\n`);

      let unregister = (): void => {};
      const finish = (): void => {
        clearInterval(timer);
        unregister();
        if (!raw.writableEnded) raw.end();
      };
      const client = {
        send: (frame: string): void => {
          if (!raw.destroyed && !raw.writableEnded) raw.write(frame);
        },
        close: finish,
      };
      unregister = bus.add(userId, client);
      const timer = setInterval(() => {
        if (isLive()) client.send(": ping\n\n");
        else finish();
      }, heartbeatMs);
      timer.unref();
      raw.on("close", finish);
      return reply;
    },
  );
}
