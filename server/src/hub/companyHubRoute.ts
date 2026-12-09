// Company hub API (CRM-3). Same policy and caller rule as the contact
// timeline: the mail sources are the session user's own.

import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import type { Db } from "../db/open.ts";
import { HttpError } from "../errors.ts";
import { companyHub } from "./companyHub.ts";
import { errors, itemSchema } from "./timelineRoute.ts";
import { makeTimelineKeys } from "./timelineKeys.ts";

const responseSchema = z.object({
  contacts: z.array(
    z.object({
      id: z.number(),
      firstName: z.string().nullable(),
      lastName: z.string().nullable(),
      title: z.string().nullable(),
      mailCount: z.number(),
    }),
  ),
  deals: z.array(
    z.object({
      id: z.number(),
      name: z.string(),
      stage: z.string(),
      amount: z.number().nullable(),
      archived: z.boolean(),
    }),
  ),
  mailCount: z.number(),
  items: z.array(itemSchema),
});

export async function companyHubRoutes(
  app: FastifyInstance,
  { db, secret }: { db: Db; secret: string },
): Promise<void> {
  const keys = makeTimelineKeys(secret);
  applyPolicy(app, "session-or-oauth");
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    "/api/companies/:id/hub",
    {
      schema: {
        tags: ["companies"],
        summary:
          "Company hub: linked contacts and deals, the caller's mail counts and a merged timeline, newest first",
        params: z.object({ id: z.coerce.number().int().min(1) }),
        response: { 200: responseSchema, ...errors },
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
      const hub = companyHub(db, keys, user.id, request.params.id);
      if (!hub) throw new HttpError(404, "Not found.");
      return hub as z.infer<typeof responseSchema>;
    },
  );
}
