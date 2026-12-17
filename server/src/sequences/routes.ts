// Sequences API (CRM-6). Policy "session-or-oauth"; a sequence and its
// enrollments belong to the owner (the super-admin sees all). Nothing here
// sends mail: a mail step only creates a task with a draft.
import { runSequences } from "./engine.ts";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import { writeAudit } from "../audit.ts";
import type { Db } from "../db/open.ts";
import { errorBodySchema, HttpError } from "../errors.ts";
import { requireParentInScope } from "../records/fkScope.ts";

const step = z
  .object({
    dayOffset: z.number().int().min(0).max(365),
    kind: z.enum(["task", "mail_draft"]).default("task"),
    text: z.string().trim().min(1).max(500),
    draft: z.string().max(5000).nullish(),
  })
  .strict();

const createBody = z
  .object({
    name: z.string().trim().min(1).max(100),
    steps: z.array(step).min(1).max(20),
  })
  .strict();

const enrollBody = z
  .object({
    contactId: z.number().int().positive().optional(),
    dealId: z.number().int().positive().optional(),
  })
  .strict();

const sequenceOut = z.object({
  id: z.number().int(),
  name: z.string(),
  createdAt: z.number().int(),
  steps: z.array(
    step.required({ kind: true }).extend({ draft: z.string().nullable() }),
  ),
});
const enrollmentOut = z.object({
  id: z.number().int(),
  sequenceId: z.number().int(),
  contactId: z.number().int(),
  dealId: z.number().int().nullable(),
  status: z.enum(["active", "stopped", "completed"]),
  startedAt: z.number().int(),
  sequenceName: z.string(),
  /** When the next step is due (epoch ms); null once nothing is left to do. */
  nextStepAt: z.number().int().nullable(),
});
const enrollmentQuery = z.object({
  contactId: z.coerce.number().int().positive().optional(),
  dealId: z.coerce.number().int().positive().optional(),
});

type SeqRow = {
  id: number;
  owner_id: number;
  name: string;
  created_at: number;
};
type EnrRow = {
  id: number;
  sequence_id: number;
  owner_id: number;
  contact_id: number;
  deal_id: number | null;
  status: "active" | "stopped" | "completed";
  started_at: number;
};

const errors = {
  400: errorBodySchema,
  401: errorBodySchema,
  403: errorBodySchema,
  404: errorBodySchema,
};

export async function sequenceRoutes(
  app: FastifyInstance,
  { db, now = Date.now }: { db: Db; now?: () => number },
): Promise<void> {
  applyPolicy(app, "session-or-oauth");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["sequences"];
  const idParam = z.object({ id: z.coerce.number().int().positive() });

  const who = (request: FastifyRequest) => {
    const p = request.principal;
    if (p?.kind !== "session") throw new HttpError(403, "Session required.");
    const u = db
      .prepare("select id, role from users where email = ?")
      .get(p.email) as { id: number; role: string } | undefined;
    if (!u) throw new HttpError(403, "Unknown user.");
    return { id: u.id, admin: u.role === "super-admin", actor: p.email };
  };
  type Me = ReturnType<typeof who>;
  const visible = (owner: number, me: Me) => me.admin || owner === me.id;

  const toSequence = (row: SeqRow): z.infer<typeof sequenceOut> => ({
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
    steps: (
      db
        .prepare(
          "select day_offset, kind, text, draft from sequence_steps where sequence_id = ? order by position",
        )
        .all(row.id) as Record<string, unknown>[]
    ).map((s) => ({
      dayOffset: s["day_offset"] as number,
      kind: s["kind"] as "task" | "mail_draft",
      text: s["text"] as string,
      draft: s["draft"] as string | null,
    })),
  });
  const toEnrollment = (e: EnrRow): z.infer<typeof enrollmentOut> => {
    const next = db
      .prepare(
        `select min(? + s.day_offset * 86400000) as at from sequence_steps s
         where s.sequence_id = ? and not exists
           (select 1 from sequence_runs r where r.enrollment_id = ? and r.step_id = s.id)`,
      )
      .get(e.started_at, e.sequence_id, e.id) as { at: number | null };
    const name = db
      .prepare("select name from sequences where id = ?")
      .get(e.sequence_id) as { name: string } | undefined;
    return {
      id: e.id,
      sequenceId: e.sequence_id,
      contactId: e.contact_id,
      dealId: e.deal_id,
      status: e.status,
      startedAt: e.started_at,
      sequenceName: name?.name ?? "",
      nextStepAt: e.status === "active" ? next.at : null,
    };
  };
  const findSequence = (id: number, me: Me): SeqRow => {
    const row = db.prepare("select * from sequences where id = ?").get(id) as
      SeqRow | undefined;
    if (!row || !visible(row.owner_id, me))
      throw new HttpError(404, "Sequence not found.");
    return row;
  };

  r.get(
    "/api/sequences",
    {
      schema: {
        tags,
        summary: "List sequences (own; all for the super-admin)",
        response: { 200: z.array(sequenceOut), ...errors },
      },
    },
    async (request) => {
      const me = who(request);
      const rows = (
        me.admin
          ? db.prepare("select * from sequences order by id desc").all()
          : db
              .prepare(
                "select * from sequences where owner_id = ? order by id desc",
              )
              .all(me.id)
      ) as SeqRow[];
      return rows.map(toSequence);
    },
  );

  r.post(
    "/api/sequences",
    {
      schema: {
        tags,
        summary:
          "Define a sequence: ordered steps with a day offset and a task text. A mail step creates a task with a draft; nothing is sent",
        body: createBody,
        response: { 201: sequenceOut, ...errors },
      },
    },
    async (request, reply) => {
      const me = who(request);
      const { name, steps } = request.body;
      const row = db.transaction(() => {
        const created = db
          .prepare(
            "insert into sequences (owner_id, name, created_at) values (?, ?, ?) returning *",
          )
          .get(me.id, name, now()) as SeqRow;
        const insert = db.prepare(
          `insert into sequence_steps (sequence_id, position, day_offset, kind, text, draft)
           values (?, ?, ?, ?, ?, ?)`,
        );
        [...steps]
          .sort((a, b) => a.dayOffset - b.dayOffset)
          .forEach((s, i) =>
            insert.run(
              created.id,
              i,
              s.dayOffset,
              s.kind,
              s.text,
              s.draft ?? null,
            ),
          );
        writeAudit(db, {
          actor: me.actor,
          action: "create",
          entity: "sequences",
          recordId: created.id,
          after: toSequence(created),
        });
        return created;
      })();
      return reply.code(201).send(toSequence(row));
    },
  );

  r.patch(
    "/api/sequences/:id",
    {
      schema: {
        tags,
        summary:
          "Edit a sequence. Steps are updated in place by order, so a step already turned into a task is not created again",
        params: idParam,
        body: createBody,
        response: { 200: sequenceOut, ...errors },
      },
    },
    async (request) => {
      const me = who(request);
      const row = findSequence(request.params.id, me);
      const { name, steps } = request.body;
      return db.transaction(() => {
        const before = toSequence(row);
        db.prepare("update sequences set name = ? where id = ?").run(
          name,
          row.id,
        );
        const ids = (
          db
            .prepare(
              "select id from sequence_steps where sequence_id = ? order by position",
            )
            .all(row.id) as { id: number }[]
        ).map((x) => x.id);
        const sorted = [...steps].sort((a, b) => a.dayOffset - b.dayOffset);
        sorted.forEach((s, i) => {
          const id = ids[i];
          if (id === undefined)
            db.prepare(
              `insert into sequence_steps (sequence_id, position, day_offset, kind, text, draft)
               values (?, ?, ?, ?, ?, ?)`,
            ).run(row.id, i, s.dayOffset, s.kind, s.text, s.draft ?? null);
          else
            db.prepare(
              `update sequence_steps set position = ?, day_offset = ?, kind = ?, text = ?, draft = ?
               where id = ?`,
            ).run(i, s.dayOffset, s.kind, s.text, s.draft ?? null, id);
        });
        for (const id of ids.slice(sorted.length))
          db.prepare("delete from sequence_steps where id = ?").run(id);
        const after = toSequence({ ...row, name });
        writeAudit(db, {
          actor: me.actor,
          action: "update",
          entity: "sequences",
          recordId: row.id,
          before,
          after,
        });
        return after;
      })();
    },
  );

  r.delete(
    "/api/sequences/:id",
    {
      schema: {
        tags,
        summary: "Delete a sequence; its enrollments stop with it",
        params: idParam,
        response: { 204: z.null(), ...errors },
      },
    },
    async (request, reply) => {
      const me = who(request);
      const row = findSequence(request.params.id, me);
      db.transaction(() => {
        const before = toSequence(row);
        db.prepare("delete from sequences where id = ?").run(row.id);
        writeAudit(db, {
          actor: me.actor,
          action: "delete",
          entity: "sequences",
          recordId: row.id,
          before,
        });
      })();
      return reply.code(204).send(null);
    },
  );

  r.get(
    "/api/sequences/enrollments",
    {
      schema: {
        tags,
        summary:
          "List enrollments (own; all for the super-admin), optionally of one contact or deal",
        querystring: enrollmentQuery,
        response: { 200: z.array(enrollmentOut), ...errors },
      },
    },
    async (request) => {
      const me = who(request);
      const { contactId, dealId } = request.query;
      const rows = db
        .prepare(
          `select * from sequence_enrollments
             where (? or owner_id = ?) and (? is null or contact_id = ?)
               and (? is null or deal_id = ?) order by id desc`,
        )
        .all(
          me.admin ? 1 : 0,
          me.id,
          contactId ?? null,
          contactId ?? null,
          dealId ?? null,
          dealId ?? null,
        ) as EnrRow[];
      return rows.map(toEnrollment);
    },
  );

  r.post(
    "/api/sequences/:id/enroll",
    {
      schema: {
        tags,
        summary:
          "Enroll a contact, or the first contact of a deal, in a sequence; its tasks appear at the set offsets",
        params: idParam,
        body: enrollBody,
        response: { 201: enrollmentOut, ...errors },
      },
    },
    async (request, reply) => {
      const me = who(request);
      const seq = findSequence(request.params.id, me);
      const { contactId, dealId } = request.body;
      if ((contactId === undefined) === (dealId === undefined)) {
        throw new HttpError(400, "Give either a contact or a deal.");
      }
      // The parent must be inside the caller's READ scope; out of scope answers 404.
      const inScope = (entity: string, table: string, id: unknown) => {
        if (!request.access) return;
        const grant = request.access.grant(entity, "read");
        if (grant?.ownerIds === null) return;
        requireParentInScope(db, table, id, grant?.ownerIds ?? []);
      };
      let contact = contactId ?? null;
      if (dealId !== undefined) {
        const deal = db
          .prepare("select contact_ids from deals where id = ?")
          .get(dealId) as { contact_ids: string | null } | undefined;
        if (!deal) throw new HttpError(404, "Deal not found.");
        inScope("deals", "deals", dealId);
        const ids = deal.contact_ids
          ? (JSON.parse(deal.contact_ids) as unknown[])
          : [];
        contact = typeof ids[0] === "number" ? ids[0] : null;
        if (contact === null)
          throw new HttpError(400, "This deal has no contact to follow up.");
      }
      inScope("contacts", "contact_refs", contact);
      if (!db.prepare("select 1 from contact_refs where id = ?").get(contact)) {
        throw new HttpError(404, "Contact not found.");
      }
      const dup = db
        .prepare(
          "select 1 from sequence_enrollments where sequence_id = ? and contact_id = ? and status = 'active'",
        )
        .get(seq.id, contact);
      if (dup) throw new HttpError(400, "This contact is already enrolled.");
      const row = db.transaction(() => {
        const created = db
          .prepare(
            `insert into sequence_enrollments (sequence_id, owner_id, contact_id, deal_id, started_at)
             values (?, ?, ?, ?, ?) returning *`,
          )
          .get(seq.id, me.id, contact, dealId ?? null, now()) as EnrRow;
        writeAudit(db, {
          actor: me.actor,
          action: "create",
          entity: "sequence_enrollments",
          recordId: created.id,
          after: toEnrollment(created),
        });
        return created;
      })();
      // Steps already due (day 0) become tasks now, not at the next tick.
      runSequences(db, now());
      const fresh = db
        .prepare("select * from sequence_enrollments where id = ?")
        .get(row.id) as EnrRow;
      return reply.code(201).send(toEnrollment(fresh));
    },
  );

  r.delete(
    "/api/sequences/enrollments/:id",
    {
      schema: {
        tags,
        summary: "Unenroll: no further task is created",
        params: idParam,
        response: { 200: enrollmentOut, ...errors },
      },
    },
    async (request) => {
      const me = who(request);
      const before = db
        .prepare("select * from sequence_enrollments where id = ?")
        .get(request.params.id) as EnrRow | undefined;
      if (!before || !visible(before.owner_id, me))
        throw new HttpError(404, "Enrollment not found.");
      return db.transaction(() => {
        const after = db
          .prepare(
            `update sequence_enrollments set status = 'stopped', stopped_at = ?
             where id = ? and status = 'active' returning *`,
          )
          .get(now(), before.id) as EnrRow | undefined;
        if (!after) return toEnrollment(before);
        writeAudit(db, {
          actor: me.actor,
          action: "update",
          entity: "sequence_enrollments",
          recordId: before.id,
          before: toEnrollment(before),
          after: toEnrollment(after),
        });
        return toEnrollment(after);
      })();
    },
  );
}
