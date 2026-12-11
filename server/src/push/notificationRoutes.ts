// Notification center API (CAL-5). Policy "session": the caller's own list only;
// the user id comes from the session, never from the URL or the body.

import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import type { Db } from "../db/open.ts";
import { errorBodySchema, HttpError } from "../errors.ts";
import { NOTIFICATION_KINDS, type NotificationStore } from "./notifications.ts";

const tags = ["push"];
const errors = {
  400: errorBodySchema,
  401: errorBodySchema,
  403: errorBodySchema,
  404: errorBodySchema,
};

const itemSchema = z.object({
  id: z.number().int(),
  kind: z.enum(NOTIFICATION_KINDS),
  title: z.string(),
  body: z.string(),
  url: z.string(),
  createdAt: z.string(),
  read: z.boolean(),
});
const listSchema = z.object({
  items: z.array(itemSchema),
  unread: z.number().int(),
});

export async function notificationRoutes(
  app: FastifyInstance,
  { db, store }: { db: Db; store: NotificationStore },
): Promise<void> {
  applyPolicy(app, "session");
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
    "/api/notifications",
    {
      schema: {
        tags,
        summary:
          "The caller's notifications, newest first, with the unread count",
        querystring: z.object({
          limit: z.coerce.number().int().min(1).max(100).default(50),
        }),
        response: { 200: listSchema, ...errors },
      },
    },
    async (request) => store.list(userIdOf(request), request.query.limit),
  );

  r.post(
    "/api/notifications/read-all",
    {
      schema: {
        tags,
        summary: "Mark every notification of the caller as read",
        body: z.object({}).strict().nullish(),
        response: { 200: listSchema, ...errors },
      },
    },
    async (request) => {
      const userId = userIdOf(request);
      store.markAllRead(userId);
      return store.list(userId, 50);
    },
  );

  r.post(
    "/api/notifications/:id/read",
    {
      schema: {
        tags,
        summary: "Mark one notification of the caller as read",
        params: z.object({ id: z.coerce.number().int().positive() }),
        body: z.object({}).strict().nullish(),
        response: { 200: listSchema, ...errors },
      },
    },
    async (request) => {
      const userId = userIdOf(request);
      if (!store.markRead(userId, request.params.id)) {
        throw new HttpError(404, "Notification not found.");
      }
      return store.list(userId, 50);
    },
  );
}
