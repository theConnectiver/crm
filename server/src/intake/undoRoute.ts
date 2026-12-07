// `POST /api/intake/:id/undo` (HUB-12): remove the appointment the server
// added by itself. `:id` is the `intake_log` row of the insertion (the undo
// token). Policy "session": a cookie, never an API token. The row must be the
// caller's own and still be an automatic insertion; anything else is a 404,
// so one user cannot learn or touch another user's insertions. The event is
// deleted from the caller's own calendar account only. After the undo the row
// reads `dismissed`, so the message is never inserted or suggested again.
// An event the user changed since the server added it (anything the snapshot
// of eventSnapshot.ts covers, or a status other than tentative) is theirs: the
// answer is 409, the event stays and the row reads `reason = 'kept'`.

import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { writeAudit } from "../audit.ts";
import { applyPolicy } from "../auth/policy.ts";
import { deleteEvent, getEvent } from "../calendar/jmap.ts";
import type { Db } from "../db/open.ts";
import { errorBodySchema, HttpError } from "../errors.ts";
import { actorOf, errors, viaStalwart } from "../mail/routes/mailboxes.ts";
import { stalwartAs } from "../stalwart/admin/index.ts";
import { eventSnapshot } from "./eventSnapshot.ts";
import { requireUserId } from "./suggestionOutcome.ts";

type Row = {
  id: number;
  message_id: string;
  event_id: string;
  snapshot: string | null;
  account_id: string;
  email: string;
};

export async function intakeUndoRoutes(
  app: FastifyInstance,
  { db }: { db: Db },
): Promise<void> {
  applyPolicy(app, "session-or-oauth");
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post(
    "/api/intake/:id/undo",
    {
      schema: {
        tags: ["intake"],
        summary:
          "Remove an appointment the server added by itself from a detected mail",
        params: z.object({ id: z.coerce.number().int().positive() }),
        body: z.object({}).strict().nullish(),
        response: { 204: z.null(), ...errors, 409: errorBodySchema },
      },
    },
    async (request, reply) => {
      const userId = requireUserId(db, request);
      const row = db
        .prepare(
          `select l.id, l.message_id, l.event_id, l.snapshot,
                  u.stalwart_account_id as account_id, u.email
           from intake_log l join users u on u.id = l.user_id
           where l.id = ? and l.user_id = ?
             and l.kind = 'suggestion' and l.action = 'inserted'
             and l.reason = 'auto' and l.event_id is not null`,
        )
        .get(request.params.id, userId) as Row | undefined;
      if (!row) throw new HttpError(404, "Not found.");

      const admin = stalwartAs(actorOf(request));
      const event = await viaStalwart(() =>
        getEvent(admin, row.account_id, row.event_id),
      );
      // A confirmed or edited event is no longer what the server added. A row
      // with no snapshot (added before HUB-17b) is checked on its status only.
      if (
        event &&
        (event.status !== "tentative" ||
          (row.snapshot !== null && eventSnapshot(event) !== row.snapshot))
      ) {
        db.prepare(
          `update intake_log set reason = 'kept'
           where id = ? and user_id = ? and action = 'inserted' and reason = 'auto'`,
        ).run(row.id, userId);
        throw new HttpError(409, "The appointment was changed since.");
      }
      if (event) {
        await viaStalwart(() =>
          deleteEvent(admin, row.account_id, row.event_id),
        );
      }
      db.transaction(() => {
        const result = db
          .prepare(
            `update intake_log
             set action = 'dismissed', reason = 'undone', event_id = null,
                 created_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
             where id = ? and user_id = ? and action = 'inserted'`,
          )
          .run(row.id, userId);
        if (result.changes === 0) return;
        writeAudit(db, {
          actor: row.email,
          action: "delete",
          entity: "calendar_event",
          recordId: row.id,
          before: { eventId: row.event_id, messageId: row.message_id },
          after: { action: "undone" },
        });
      })();
      return reply
        .header("cache-control", "private, no-store")
        .status(204)
        .send(null);
    },
  );
}
