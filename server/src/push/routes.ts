// Web Push subscription API (PUSH-2, PRD 14). Policy "session": a signed-in
// user's cookie only, never an API token. The guard already refuses a disabled
// user (401), so no handler re-checks it.
//
// Push disabled (no VAPID keys): public-key and the subscription routes answer
// 404 (there is nothing to subscribe to). The preferences routes keep working:
// they are plain per-user settings, harmless without keys.
//
// Subscribing with an endpoint that another user holds is a 409, never a
// re-assignment: a stolen or replayed endpoint must not move a device between
// accounts. The message is the same whoever holds it. A client that really
// switched accounts on one browser unsubscribes in the browser and subscribes again
// for a fresh endpoint.

import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { tooMany } from "../auth/guard.ts";
import { applyPolicy } from "../auth/policy.ts";
import type { Config } from "../config.ts";
import type { Db } from "../db/open.ts";
import { errorBodySchema, HttpError } from "../errors.ts";
import { createRateLimiter } from "../security/rate-limit.ts";
import { isAllowedPushEndpoint, MAX_ENDPOINT_LENGTH } from "./endpointGuard.ts";
import type { PushSender } from "./sender.ts";

const SUBSCRIBE_PER_HOUR = 10;
const TEST_PER_HOUR = 5;
const HOUR_MS = 3_600_000;

const errors = {
  400: errorBodySchema,
  401: errorBodySchema,
  403: errorBodySchema,
  404: errorBodySchema,
  409: errorBodySchema,
  429: errorBodySchema,
};

const base64urlBytes = (length: number, leading?: number) =>
  z
    .string()
    .regex(/^[A-Za-z0-9_-]+$/, "must be base64url")
    .refine((value) => {
      const bytes = Buffer.from(value, "base64url");
      return (
        bytes.length === length &&
        (leading === undefined || bytes[0] === leading)
      );
    }, `must decode to ${length} bytes`);

const endpoint = z
  .string()
  .max(MAX_ENDPOINT_LENGTH)
  .refine(
    isAllowedPushEndpoint,
    "endpoint host is not an allowed push service",
  );

const subscribeBody = z
  .object({
    endpoint,
    keys: z
      .object({ p256dh: base64urlBytes(65, 0x04), auth: base64urlBytes(16) })
      .strict(),
    label: z.string().trim().min(1).max(100).optional(),
  })
  .strict();

const unsubscribeBody = z
  .object({ endpoint: z.string().max(MAX_ENDPOINT_LENGTH) })
  .strict();

const deviceOut = z.object({
  id: z.string(),
  label: z.string().nullable(),
  host: z.string(),
  endpointHash: z.string(),
  created_at: z.string(),
  last_success_at: z.string().nullable(),
});

const prefsSchema = z
  .object({
    mail: z.boolean(),
    invitation: z.boolean(),
    reminder: z.boolean(),
    overdue: z.boolean(),
  })
  .strict();

export type PushRoutesDeps = {
  db: Db;
  config: Config;
  now: () => number;
  sender: PushSender;
};

export async function pushRoutes(
  app: FastifyInstance,
  { db, config, now, sender }: PushRoutesDeps,
): Promise<void> {
  applyPolicy(app, "session");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["push"];
  const subscribeLimit = createRateLimiter({
    max: SUBSCRIBE_PER_HOUR,
    windowMs: HOUR_MS,
    now,
  });

  const testLimit = createRateLimiter({
    max: TEST_PER_HOUR,
    windowMs: HOUR_MS,
    now,
  });

  const userIdOf = (request: {
    principal?: { kind: string; email?: string };
  }) => {
    const p = request.principal;
    const row =
      p?.kind === "session" && p.email
        ? (db.prepare("select id from users where email = ?").get(p.email) as
            { id: number } | undefined)
        : undefined;
    if (!row) throw new HttpError(403, "This route needs a session.");
    return row.id;
  };
  const requirePush = () => {
    if (!config.push) throw new HttpError(404, "Push is not enabled.");
    return config.push;
  };

  r.get(
    "/api/push/public-key",
    {
      schema: {
        tags,
        summary: "VAPID public key (404 when push is disabled)",
        response: { 200: z.object({ publicKey: z.string() }), ...errors },
      },
    },
    async () => ({ publicKey: requirePush().publicKey }),
  );

  r.post(
    "/api/push/subscriptions",
    {
      schema: {
        tags,
        summary:
          "Register this device (upsert by endpoint; 409 if another user holds it)",
        body: subscribeBody,
        response: { 204: z.null(), ...errors },
      },
    },
    async (request, reply) => {
      requirePush();
      const userId = userIdOf(request);
      const over = subscribeLimit.hit(String(userId));
      if (!over.allowed) tooMany(reply, over.retryAfterSeconds);
      const { endpoint: url, keys, label } = request.body;
      const stamp = new Date(now()).toISOString();
      db.transaction(() => {
        const held = db
          .prepare("select user_id from push_subscriptions where endpoint = ?")
          .get(url) as { user_id: number } | undefined;
        if (held && held.user_id !== userId) {
          throw new HttpError(409, "This endpoint is already registered.");
        }
        if (held) {
          db.prepare(
            `update push_subscriptions set p256dh = ?, auth = ?,
               user_agent_label = coalesce(?, user_agent_label), failure_count = 0
             where endpoint = ? and user_id = ?`,
          ).run(keys.p256dh, keys.auth, label ?? null, url, userId);
        } else {
          db.prepare(
            `insert into push_subscriptions
               (id, user_id, endpoint, p256dh, auth, user_agent_label, created_at)
             values (?, ?, ?, ?, ?, ?, ?)`,
          ).run(
            randomUUID(),
            userId,
            url,
            keys.p256dh,
            keys.auth,
            label ?? null,
            stamp,
          );
        }
      })();
      return reply.code(204).send(null);
    },
  );

  r.delete(
    "/api/push/subscriptions",
    {
      schema: {
        tags,
        summary: "Remove this device (own rows only; 204 even if absent)",
        body: unsubscribeBody,
        response: { 204: z.null(), ...errors },
      },
    },
    async (request, reply) => {
      requirePush();
      db.prepare(
        "delete from push_subscriptions where endpoint = ? and user_id = ?",
      ).run(request.body.endpoint, userIdOf(request));
      return reply.code(204).send(null);
    },
  );

  r.get(
    "/api/push/subscriptions",
    {
      schema: {
        tags,
        summary:
          "The caller's devices (host and endpoint hash only, never keys or full endpoint)",
        response: {
          200: z.object({ subscriptions: z.array(deviceOut) }),
          ...errors,
        },
      },
    },
    async (request) => {
      requirePush();
      const rows = db
        .prepare(
          `select id, endpoint, user_agent_label, created_at, last_success_at
           from push_subscriptions where user_id = ? order by created_at, id`,
        )
        .all(userIdOf(request)) as {
        id: string;
        endpoint: string;
        user_agent_label: string | null;
        created_at: string;
        last_success_at: string | null;
      }[];
      return {
        subscriptions: rows.map((row) => ({
          id: row.id,
          label: row.user_agent_label,
          host: new URL(row.endpoint).hostname,
          endpointHash: createHash("sha256").update(row.endpoint).digest("hex"),
          created_at: row.created_at,
          last_success_at: row.last_success_at,
        })),
      };
    },
  );

  r.post(
    "/api/push/test",
    {
      schema: {
        tags,
        summary: "Send a test notification to the caller's own devices",
        body: z.object({}).strict().optional(),
        response: {
          200: z.object({ sent: z.number(), failed: z.number() }),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      requirePush();
      const userId = userIdOf(request);
      const over = testLimit.hit(String(userId));
      if (!over.allowed) tooMany(reply, over.retryAfterSeconds);
      return sender.sendToUser(
        userId,
        {
          title: "COSMO CRM",
          body: "Notifications activées sur cet appareil.",
          url: "/",
          tag: "test",
        },
        { ttl: 60, topic: "test" },
      );
    },
  );

  const readPrefs = (userId: number) => {
    const row = db
      .prepare(
        "select mail, invitation, reminder, overdue from push_prefs where user_id = ?",
      )
      .get(userId) as
      Record<keyof z.infer<typeof prefsSchema>, number> | undefined;
    return {
      mail: (row?.mail ?? 1) === 1,
      invitation: (row?.invitation ?? 1) === 1,
      reminder: (row?.reminder ?? 1) === 1,
      overdue: (row?.overdue ?? 1) === 1,
    };
  };

  r.get(
    "/api/push/prefs",
    {
      schema: {
        tags,
        summary: "Trigger switches (all true when never set)",
        response: { 200: prefsSchema, ...errors },
      },
    },
    async (request) => readPrefs(userIdOf(request)),
  );

  r.put(
    "/api/push/prefs",
    {
      schema: {
        tags,
        summary: "Replace the trigger switches",
        body: prefsSchema,
        response: { 200: prefsSchema, ...errors },
      },
    },
    async (request) => {
      const userId = userIdOf(request);
      const p = request.body;
      db.prepare(
        `insert into push_prefs (user_id, mail, invitation, reminder, overdue)
         values (?, ?, ?, ?, ?)
         on conflict(user_id) do update set mail = excluded.mail,
           invitation = excluded.invitation, reminder = excluded.reminder,
           overdue = excluded.overdue`,
      ).run(userId, +p.mail, +p.invitation, +p.reminder, +p.overdue);
      return readPrefs(userId);
    },
  );
}
