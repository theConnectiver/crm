import type { FastifyInstance, FastifyRequest } from "fastify";
import { applyPolicy } from "../auth/policy.ts";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import type { Db } from "../db/open.ts";
import { errorBodySchema } from "../errors.ts";
import { RESOURCES } from "./defs.ts";
import {
  createDef,
  deleteDef,
  entitySchema,
  getDef,
  listDefs,
  updateDef,
} from "./service.ts";

const def = z.record(z.string(), z.unknown()).describe("A definition row");
const body = z
  .record(z.string(), z.unknown())
  .describe("Definition fields; invalid values give 422");
const id = z.coerce.number().int().min(1);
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

/**
 * CRUD over the metadata tables. Reads need any credential; writes need a
 * session or a write token (the guard already refuses read tokens on writes).
 */
export async function metaRoutes(
  app: FastifyInstance,
  {
    db,
    actorOf = () => null,
  }: { db: Db; actorOf?: (r: FastifyRequest) => string | null },
): Promise<void> {
  applyPolicy(app, "session-or-token");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["meta"];

  r.get(
    "/api/meta/schema/:entity",
    {
      schema: {
        tags,
        summary: "An entity with its custom field definitions",
        params: z.object({ entity: z.string() }),
        response: { 200: def, ...errors },
      },
    },
    async (request) => entitySchema(db, request.params.entity),
  );

  for (const res of RESOURCES) {
    const base = `/api/meta/${res.path}`;
    r.get(
      base,
      {
        schema: {
          tags,
          summary: `List ${res.path}`,
          response: { 200: z.array(def), ...errors },
        },
      },
      async () => listDefs(db, res),
    );
    r.post(
      base,
      {
        schema: {
          tags,
          summary: `Create one of ${res.path}`,
          body,
          response: { 201: def, ...errors },
        },
      },
      async (request, reply) =>
        reply
          .status(201)
          .send(createDef(db, res, request.body, actorOf(request))),
    );
    r.get(
      `${base}/:id`,
      {
        schema: {
          tags,
          summary: `Read one of ${res.path}`,
          params: z.object({ id }),
          response: { 200: def, ...errors },
        },
      },
      async (request) => getDef(db, res, request.params.id),
    );
    r.patch(
      `${base}/:id`,
      {
        schema: {
          tags,
          summary: `Update one of ${res.path}`,
          params: z.object({ id }),
          body,
          response: { 200: def, ...errors },
        },
      },
      async (request) =>
        updateDef(db, res, request.params.id, request.body, actorOf(request)),
    );
    r.delete(
      `${base}/:id`,
      {
        schema: {
          tags,
          summary: `Delete one of ${res.path}`,
          params: z.object({ id }),
          response: { 200: def, ...errors },
        },
      },
      async (request) =>
        deleteDef(db, res, request.params.id, actorOf(request)),
    );
  }
}
