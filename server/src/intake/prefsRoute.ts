// `GET|PUT /api/intake/prefs`: the signed-in user's own intake switches
// (INT-3: invitations are added automatically; on unless switched off, D-I2).
// Policy "session": a cookie, never an API token; the row is always the
// caller's own, so there is no id to guess.

import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import type { Db } from "../db/open.ts";
import { errorBodySchema, HttpError } from "../errors.ts";

const prefsSchema = z
  .object({
    autoInvitations: z
      .boolean()
      .describe("Add verified invitations to the calendar as tentative"),
  })
  .strict();

const errors = {
  400: errorBodySchema,
  401: errorBodySchema,
  403: errorBodySchema,
};

export async function intakePrefsRoutes(
  app: FastifyInstance,
  { db }: { db: Db },
): Promise<void> {
  applyPolicy(app, "session");
  const r = app.withTypeProvider<ZodTypeProvider>();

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
  const read = (userId: number) => {
    const row = db
      .prepare("select auto_invitations from intake_prefs where user_id = ?")
      .get(userId) as { auto_invitations: number } | undefined;
    return { autoInvitations: (row?.auto_invitations ?? 1) === 1 };
  };

  r.get(
    "/api/intake/prefs",
    {
      schema: {
        tags: ["intake"],
        summary: "Intake switches (on when never set)",
        response: { 200: prefsSchema, ...errors },
      },
    },
    async (request) => read(userIdOf(request)),
  );

  r.put(
    "/api/intake/prefs",
    {
      schema: {
        tags: ["intake"],
        summary: "Replace the intake switches",
        body: prefsSchema,
        response: { 200: prefsSchema, ...errors },
      },
    },
    async (request) => {
      const userId = userIdOf(request);
      db.prepare(
        `insert into intake_prefs (user_id, auto_invitations) values (?, ?)
         on conflict(user_id) do update set auto_invitations = excluded.auto_invitations`,
      ).run(userId, +request.body.autoInvitations);
      return read(userId);
    },
  );
}
