import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import type { Db } from "../db/open.ts";
import { errorBodySchema, HttpError } from "../errors.ts";
import {
  createRecord,
  deleteRecord,
  getRecord,
  listRecords,
  updateRecord,
} from "./objectRecords.ts";
import {
  createObject,
  deleteObject,
  getObject,
  listObjects,
  updateObject,
} from "./objects.ts";

const json = z.record(z.string(), z.unknown());
const errors = {
  400: errorBodySchema,
  401: errorBodySchema,
  403: errorBodySchema,
  404: errorBodySchema,
  409: errorBodySchema,
  422: errorBodySchema,
  429: errorBodySchema,
  500: errorBodySchema,
};
const key = z.object({ key: z.string().min(1).max(40) });
const recordParams = key.extend({ id: z.coerce.number().int().min(1) });

/** The CRM user behind the request: a session's user, else the super-admin (an API token has no user). */
function currentUser(
  db: Db,
  request: FastifyRequest,
): { id: number; role: string } | null {
  const p = request.principal;
  const row =
    p?.kind === "session"
      ? db.prepare("select id, role from users where email = ?").get(p.email)
      : db
          .prepare("select id, role from users where role = 'super-admin'")
          .get();
  return (row as { id: number; role: string } | undefined) ?? null;
}

/**
 * Custom objects (CRM-8): definitions (read by everyone, written by the
 * super-admin) and their records (any user; ownership is a field, as for the
 * other entities: only the super-admin hands a record to another user).
 */
export async function objectRoutes(
  app: FastifyInstance,
  {
    db,
    actorOf = () => null,
  }: { db: Db; actorOf?: (r: FastifyRequest) => string | null },
): Promise<void> {
  applyPolicy(app, "session-or-oauth");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["objects"];
  const admin = { policy: "super-admin" as const };

  const checkOwner = (request: FastifyRequest, owner: unknown) => {
    if (owner === undefined || owner === null) return;
    const me = currentUser(db, request);
    if (!db.prepare("select 1 from users where id = ?").get(owner as number))
      throw new HttpError(400, "owner_id: no such user");
    if (me && me.role !== "super-admin" && owner !== me.id)
      throw new HttpError(
        403,
        "owner_id: only the super-admin can assign a record to another user",
      );
  };

  r.get(
    "/api/objects",
    {
      schema: {
        tags,
        summary: "List the custom objects with their fields and record counts",
        response: { 200: z.array(json), ...errors },
      },
    },
    async () => listObjects(db),
  );
  r.post(
    "/api/objects",
    {
      config: admin,
      schema: {
        tags,
        summary:
          "Define a custom object (super-admin): key, French label, typed fields (text, number, date, choice, link to contact, company or deal)",
        body: z.record(z.string(), z.unknown()),
        response: { 201: json, ...errors },
      },
    },
    async (request, reply) =>
      reply.status(201).send(createObject(db, request.body, actorOf(request))),
  );
  r.get(
    "/api/objects/:key",
    {
      schema: {
        tags,
        summary: "Read a custom object definition",
        params: key,
        response: { 200: json, ...errors },
      },
    },
    async (request) => getObject(db, request.params.key),
  );
  r.patch(
    "/api/objects/:key",
    {
      config: admin,
      schema: {
        tags,
        summary:
          "Rename a custom object or change its fields (super-admin); the type of an existing field cannot change",
        params: key,
        body: z.record(z.string(), z.unknown()),
        response: { 200: json, ...errors },
      },
    },
    async (request) =>
      updateObject(db, request.params.key, request.body, actorOf(request)),
  );
  r.delete(
    "/api/objects/:key",
    {
      config: admin,
      schema: {
        tags,
        summary:
          "Delete a custom object definition (super-admin). With records, answers 409 until called with confirm=true, which deletes them too.",
        params: key,
        querystring: z.object({
          confirm: z
            .enum(["true", "false"])
            .default("false")
            .transform((v) => v === "true"),
        }),
        response: { 200: json, ...errors },
      },
    },
    async (request) =>
      deleteObject(
        db,
        request.params.key,
        request.query.confirm,
        actorOf(request),
      ),
  );

  r.get(
    "/api/objects/:key/records",
    {
      schema: {
        tags,
        summary:
          "List the records of a custom object, newest first; filter by title (q) or by a link field and its target id",
        params: key,
        querystring: z.object({
          q: z.string().max(200).optional(),
          field: z.string().max(40).optional(),
          target_id: z.coerce.number().int().min(1).optional(),
          limit: z.coerce.number().int().min(1).max(200).default(50),
          offset: z.coerce.number().int().min(0).default(0),
        }),
        response: {
          200: z.object({ total: z.number().int(), items: z.array(json) }),
          ...errors,
        },
      },
    },
    async (request) => {
      const { target_id, ...q } = request.query;
      return listRecords(db, request.params.key, { ...q, targetId: target_id });
    },
  );
  const recordBody = z.object({
    data: z.record(z.string(), z.unknown()),
    owner_id: z.number().int().min(1).nullable().optional(),
  });
  r.post(
    "/api/objects/:key/records",
    {
      schema: {
        tags,
        summary:
          "Create a record of a custom object; data holds the field values, a link field the id of its contact, company or deal",
        params: key,
        body: recordBody,
        response: { 201: json, ...errors },
      },
    },
    async (request, reply) => {
      checkOwner(request, request.body.owner_id);
      return reply
        .status(201)
        .send(
          createRecord(
            db,
            request.params.key,
            request.body,
            currentUser(db, request)?.id ?? null,
            actorOf(request),
          ),
        );
    },
  );
  r.get(
    "/api/objects/:key/records/:id",
    {
      schema: {
        tags,
        summary: "Read a record of a custom object",
        params: recordParams,
        response: { 200: json, ...errors },
      },
    },
    async (request) => getRecord(db, request.params.key, request.params.id),
  );
  r.patch(
    "/api/objects/:key/records/:id",
    {
      schema: {
        tags,
        summary:
          "Update a record of a custom object; only the given fields change, null clears an optional one",
        params: recordParams,
        body: recordBody.partial(),
        response: { 200: json, ...errors },
      },
    },
    async (request) => {
      checkOwner(request, request.body.owner_id);
      return updateRecord(
        db,
        request.params.key,
        request.params.id,
        request.body,
        actorOf(request),
      );
    },
  );
  r.delete(
    "/api/objects/:key/records/:id",
    {
      schema: {
        tags,
        summary: "Delete a record of a custom object",
        params: recordParams,
        response: { 200: json, ...errors },
      },
    },
    async (request) =>
      deleteRecord(db, request.params.key, request.params.id, actorOf(request)),
  );
}
