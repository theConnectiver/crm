import type { FastifyInstance, FastifyRequest } from "fastify";
import { applyPolicy } from "../auth/policy.ts";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { auditMark, releaseAfter } from "../attachments/service.ts";
import {
  createContact,
  deleteContact,
  previewCreateContact,
  previewDeleteContact,
  previewUpdateContact,
  updateContact,
  type WriteDeps,
} from "../contacts/writeThrough.ts";
import type { BookInit } from "../contacts/ensureBook.ts";
import { stalwartAs } from "../stalwart/admin/index.ts";
import type { Db } from "../db/open.ts";
import { HttpError, errorBodySchema } from "../errors.ts";
import { dryRun, wantsDryRun } from "./dryRun.ts";
import { ENTITY_NAMES, entityOf } from "./entities.ts";
import { requireParentsInScope } from "./fkScope.ts";
import {
  createRecord,
  deleteRecord,
  fetchRow,
  getRecord,
  listRecords,
  assertCascadeInScope,
  ownerInScope,
  updateRecord,
} from "./service.ts";
import type { Operation } from "../auth/roles.ts";

export type RecordsOptions = {
  db: Db;
  /** Who is acting, for the audit log (see `actorOf` in security/). */
  actorOf?: (request: FastifyRequest) => string | null;
  /** Where attachment files live; files a change leaves unreferenced are deleted. */
  attachmentsDir: string;
  /** Prepares the shared address book when a contact write finds it missing. */
  initBook?: BookInit;
};

/**
 * The CRM user behind the request: the session's user, or the super-admin for
 * an API token (a token has no user of its own).
 */
function currentUserId(db: Db, request: FastifyRequest): number | null {
  const p = request.principal;
  const row =
    p?.kind === "session"
      ? db.prepare("select id from users where email = ?").get(p.email)
      : db.prepare("select id from users where role = 'super-admin'").get();
  return (row as { id: number } | undefined)?.id ?? null;
}

const OWNER_CHOICE_ENTITIES = new Set([
  "tasks",
  "contact_notes",
  "company_notes",
  "deal_notes",
]);

/**
 * Task and note owners (PRD E15): a session user who is not the super-admin
 * can only name themselves as the owner (the author cannot be impersonated). API tokens act as the super-admin.
 */
function requireOwnerChoice(
  db: Db,
  request: FastifyRequest,
  entityName: string,
  payload: unknown,
): void {
  const owner = (payload as { owner_id?: unknown } | null)?.owner_id;
  if (!OWNER_CHOICE_ENTITIES.has(entityName) || typeof owner !== "number")
    return;
  const p = request.principal;
  if (p?.kind !== "session") return;
  const me = db
    .prepare("select id, role from users where email = ?")
    .get(p.email) as { id: number; role: string } | undefined;
  if (me && me.role !== "super-admin" && owner !== me.id) {
    throw new HttpError(
      403,
      "owner_id: only the super-admin can assign a record to another user",
    );
  }
}

/**
 * Owners a role lets this request reach (CRM-7): null for every row. The guard
 * already refused an operation the role does not grant at all.
 */
function scopeOf(
  request: FastifyRequest,
  entityName: string,
  op: Operation,
): number[] | null {
  return request.access?.grant(entityName, op)?.ownerIds ?? null;
}

/** A role limited to own or team rows cannot create, move or edit a row out of its scope. */
function requireInScope(
  db: Db,
  request: FastifyRequest,
  entityName: string,
  op: Operation,
  id: number | null,
  payload: unknown,
): void {
  const owners = scopeOf(request, entityName, op);
  if (owners === null) return;
  const current =
    id === null ? undefined : fetchRow(db, entityOf(entityName), id);
  if (id !== null && (!current || !ownerInScope(current, owners))) {
    throw new HttpError(404, "Record not found");
  }
  const owner = (payload as { owner_id?: unknown } | null)?.owner_id;
  if (
    owner !== undefined &&
    (typeof owner !== "number" || !owners.includes(owner))
  ) {
    throw new HttpError(403, "owner_id: outside what your role allows");
  }
  requireParentsInScope(
    db,
    entityName,
    payload,
    (parent) => request.access?.grant(parent, "read")?.ownerIds,
    current,
  );
}

const entity = z
  .enum(ENTITY_NAMES)
  .describe("Entity name: " + ENTITY_NAMES.join(", "));
const recordId = z.coerce.number().int().min(1).describe("Record id");
const record = z
  .record(z.string(), z.unknown())
  .describe("A record: its columns plus custom_data (object)");
const body = z
  .record(z.string(), z.unknown())
  .describe(
    "Writable columns of the entity; unknown or read-only keys are refused",
  );

const errors = {
  400: errorBodySchema,
  401: errorBodySchema,
  403: errorBodySchema,
  429: errorBodySchema,
  404: errorBodySchema,
  405: errorBodySchema,
  409: errorBodySchema,
  422: errorBodySchema,
  500: errorBodySchema,
  503: errorBodySchema,
};

const listQuery = z
  .object({
    order: z
      .string()
      .optional()
      .describe("Sort keys, comma separated, as column.asc or column.desc"),
    limit: z.string().optional().describe("Page size, 1 to 1000, default 25"),
    offset: z.string().optional().describe("Rows to skip, default 0"),
    q: z
      .string()
      .optional()
      .describe(
        "Text search: every word must appear in at least one of the entity's search columns (companies, companies_summary, contacts_summary, deals); other entities answer 400. Combines with the filters by AND.",
      ),
  })
  .catchall(z.string())
  .describe(
    "Filters are column=value or column@op=value with op one of eq, neq, gt, gte, lt, lte, like, ilike, in, nin, is, cs. cs (contains) is for list fields such as tags: tags@cs={1,2} keeps rows holding every value. Example: name@ilike=%25acme%25&id@in=1,2,3. in and nin (not in) take comma separated values, is takes null or notnull. Several filters combine with AND.",
  );

/** What the contact write-through needs: a Stalwart client only for a session (it has an Actor). */
export function contactDeps(
  db: Db,
  request: FastifyRequest,
  actor: string | null,
  initBook?: BookInit,
): WriteDeps {
  const who = request.actor;
  return { db, actor, initBook, admin: () => (who ? stalwartAs(who) : null) };
}

/** Register the generic records routes. Protect them by registering this plugin inside an authenticated scope. */
export async function recordsRoutes(
  app: FastifyInstance,
  { db, actorOf = () => null, attachmentsDir, initBook }: RecordsOptions,
): Promise<void> {
  applyPolicy(app, "session-or-token");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["records"];

  r.get(
    "/api/:entity",
    {
      schema: {
        tags,
        summary: "List records with filters, sort and pagination",
        description:
          "The Content-Range response header reads `first-last/total`, or `*/total` for an empty page.",
        params: z.object({ entity }),
        querystring: listQuery,
        response: { 200: z.array(record), ...errors },
      },
    },
    async (request, reply) => {
      const { rows, total, offset } = listRecords(
        db,
        request.params.entity,
        request.query as Record<string, string>,
        scopeOf(request, request.params.entity, "read"),
        scopeOf(request, "users", "read"),
      );
      const range =
        rows.length === 0 ? "*" : `${offset}-${offset + rows.length - 1}`;
      void reply.header("Content-Range", `${range}/${total}`);
      return rows;
    },
  );

  r.post(
    "/api/:entity",
    {
      schema: {
        tags,
        summary: "Create a record",
        description:
          "Contacts are created in the shared address book on Stalwart first, then in the mirror (the book is prepared on first use; 503 while Stalwart is down; needs a session).",
        params: z.object({ entity }),
        body,
        response: { 201: record, ...errors },
      },
    },
    async (request, reply) => {
      requireOwnerChoice(db, request, request.params.entity, request.body);
      requireInScope(
        db,
        request,
        request.params.entity,
        "write",
        null,
        request.body,
      );
      if (wantsDryRun(request)) {
        // Same checks as a real create, then the write inside a transaction
        // that rolls back: the preview is answered, nothing is committed.
        const preview =
          request.params.entity === "contacts"
            ? await previewCreateContact(
                contactDeps(db, request, actorOf(request), initBook),
                request.body,
                currentUserId(db, request),
              )
            : {
                before: null,
                after: dryRun(db, () =>
                  createRecord(
                    db,
                    request.params.entity,
                    request.body,
                    actorOf(request),
                    currentUserId(db, request),
                  ),
                ),
              };
        return reply.status(200).send({ dryRun: true, ...preview });
      }
      const created =
        request.params.entity === "contacts"
          ? await createContact(
              contactDeps(db, request, actorOf(request), initBook),
              request.body,
              currentUserId(db, request),
            )
          : createRecord(
              db,
              request.params.entity,
              request.body,
              actorOf(request),
              currentUserId(db, request),
            );
      return reply.status(201).send(created);
    },
  );

  r.get(
    "/api/:entity/:id",
    {
      schema: {
        tags,
        summary: "Read one record",
        params: z.object({ entity, id: recordId }),
        response: { 200: record, ...errors },
      },
    },
    async (request) =>
      getRecord(
        db,
        request.params.entity,
        request.params.id,
        scopeOf(request, request.params.entity, "read"),
        scopeOf(request, "users", "read"),
      ),
  );

  r.patch(
    "/api/:entity/:id",
    {
      schema: {
        tags,
        summary: "Update some fields of a record",
        description:
          "Contact names, e-mails, phones, title, background, LinkedIn and avatar go to Stalwart first (session needed); CRM-only contact fields stay local.",
        params: z.object({ entity, id: recordId }),
        body,
        response: { 200: record, ...errors },
      },
    },
    async (request) => {
      requireOwnerChoice(db, request, request.params.entity, request.body);
      requireInScope(
        db,
        request,
        request.params.entity,
        "write",
        request.params.id,
        request.body,
      );
      if (wantsDryRun(request)) {
        // Preview only: no audit mark, no release of attachment files.
        const preview =
          request.params.entity === "contacts"
            ? await previewUpdateContact(
                contactDeps(db, request, actorOf(request), initBook),
                request.params.id,
                request.body,
              )
            : {
                before:
                  fetchRow(
                    db,
                    entityOf(request.params.entity),
                    request.params.id,
                  ) ?? null,
                after: dryRun(db, () =>
                  updateRecord(
                    db,
                    request.params.entity,
                    request.params.id,
                    request.body,
                    actorOf(request),
                  ),
                ),
              };
        return { dryRun: true, ...preview };
      }
      const mark = auditMark(db);
      const updated =
        request.params.entity === "contacts"
          ? await updateContact(
              contactDeps(db, request, actorOf(request), initBook),
              request.params.id,
              request.body,
            )
          : updateRecord(
              db,
              request.params.entity,
              request.params.id,
              request.body,
              actorOf(request),
            );
      await releaseAfter(db, attachmentsDir, mark, actorOf(request));
      return updated;
    },
  );

  r.delete(
    "/api/:entity/:id",
    {
      schema: {
        tags,
        summary: "Delete a record and return its last state",
        description:
          "Child rows owned by the record (notes, tasks, deals, deal notes) are deleted with it and audited with a cascade cause. Deleting a company never deletes contacts: they are detached (company_id set to NULL), one audit row each, and their notes and tasks are untouched. Deleting a contact writes its audit entry with a snapshot first, then destroys the card on Stalwart, then drops the mirror row; if the audit cannot be written nothing is sent to Stalwart.",
        params: z.object({ entity, id: recordId }),
        querystring: z.object({
          ifUnused: z
            .literal("1")
            .optional()
            .describe(
              "Contacts only: refuse with 409, deleting nothing, while a note, task, appointment, deal or mail link references the contact (any owner).",
            ),
        }),
        response: { 200: record, ...errors },
      },
    },
    async (request) => {
      requireInScope(
        db,
        request,
        request.params.entity,
        "delete",
        request.params.id,
        null,
      );
      assertCascadeInScope(
        db,
        entityOf(request.params.entity),
        request.params.id,
        scopeOf(request, request.params.entity, "delete"),
      );
      if (wantsDryRun(request)) {
        // Preview only: no audit mark, no release of attachment files.
        const preview =
          request.params.entity === "contacts"
            ? await previewDeleteContact(
                contactDeps(db, request, actorOf(request), initBook),
                request.params.id,
                { ifUnused: request.query.ifUnused === "1" },
              )
            : {
                before: dryRun(db, () =>
                  deleteRecord(
                    db,
                    request.params.entity,
                    request.params.id,
                    actorOf(request),
                  ),
                ),
                after: null,
              };
        return { dryRun: true, ...preview };
      }
      const mark = auditMark(db);
      const deleted =
        request.params.entity === "contacts"
          ? await deleteContact(
              contactDeps(db, request, actorOf(request), initBook),
              request.params.id,
              { ifUnused: request.query.ifUnused === "1" },
            )
          : deleteRecord(
              db,
              request.params.entity,
              request.params.id,
              actorOf(request),
            );
      await releaseAfter(db, attachmentsDir, mark, actorOf(request));
      return deleted;
    },
  );
}
