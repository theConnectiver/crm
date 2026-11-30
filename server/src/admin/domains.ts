import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { writeAudit } from "../audit.ts";
import { applyPolicy } from "../auth/policy.ts";
import type { Db } from "../db/open.ts";
import { errorBodySchema } from "../errors.ts";
import type { Domain, WithId } from "../stalwart/admin/index.ts";
import { adminClient, notFound, viaStalwart } from "./shared.ts";

const HOSTNAME =
  /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export const domainSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  enabled: z.boolean(),
  aliases: z.array(z.string()),
  createdAt: z.string(),
});
export type DomainView = z.infer<typeof domainSchema>;

export const toDomainView = (d: WithId<Domain>): DomainView => ({
  id: d.id,
  name: d.name,
  description: d.description,
  enabled: d.enable,
  aliases: Object.keys(d.aliases ?? {}).sort(),
  createdAt: d.createdAt,
});

export const adminErrors = {
  400: errorBodySchema,
  401: errorBodySchema,
  403: errorBodySchema,
  404: errorBodySchema,
  422: errorBodySchema,
  429: errorBodySchema,
  500: errorBodySchema,
  502: errorBodySchema,
  503: errorBodySchema,
  504: errorBodySchema,
};

/** A Stalwart object id: letters, digits, dash, underscore. */
export const stalwartId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const idParams = z.object({ id: stalwartId });
const createBody = z.object({
  name: z
    .string()
    .trim()
    .toLowerCase()
    .regex(HOSTNAME, "must be a domain name such as example.com"),
  description: z.string().max(200).nullable().optional(),
  enabled: z.boolean().optional(),
});
const patchBody = z
  .object({
    description: z.string().max(200).nullable().optional(),
    enabled: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "at least one field is required");

/**
 * Administration of Stalwart domains (AD1). Super-admin only: the guard's
 * "super-admin" policy decides, the menu entry is only a convenience.
 */
export async function domainRoutes(
  app: FastifyInstance,
  {
    db,
    actorOf,
  }: { db: Db; actorOf: (request: FastifyRequest) => string | null },
): Promise<void> {
  applyPolicy(app, "super-admin");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["admin"];

  const load = async (request: FastifyRequest, id: string) => {
    const { list } = await viaStalwart(() =>
      adminClient(request).get("x:Domain", [id]),
    );
    const found = list[0];
    if (!found) throw notFound("Domain");
    return found;
  };

  r.get(
    "/api/admin/domains",
    {
      schema: {
        tags,
        summary: "List the domains",
        response: { 200: z.array(domainSchema), ...adminErrors },
      },
    },
    async (request) => {
      const admin = adminClient(request);
      const { list } = await viaStalwart(async () => {
        const { ids } = await admin.query("x:Domain");
        return admin.get("x:Domain", ids);
      });
      return list
        .map(toDomainView)
        .sort((a, b) => a.name.localeCompare(b.name));
    },
  );

  r.get(
    "/api/admin/domains/:id",
    {
      schema: {
        tags,
        summary: "One domain",
        params: idParams,
        response: { 200: domainSchema, ...adminErrors },
      },
    },
    async (request) => toDomainView(await load(request, request.params.id)),
  );

  r.post(
    "/api/admin/domains",
    {
      schema: {
        tags,
        summary: "Create a domain",
        body: createBody,
        response: { 201: domainSchema, ...adminErrors },
      },
    },
    async (request, reply) => {
      const { name, description, enabled } = request.body;
      const { created } = await viaStalwart(() =>
        adminClient(request).set("x:Domain", {
          create: {
            new: {
              name,
              ...(description !== undefined ? { description } : {}),
              ...(enabled !== undefined ? { enable: enabled } : {}),
            },
          },
        }),
      );
      const id = created["new"]?.id;
      if (typeof id !== "string") throw notFound("Created domain");
      const view = toDomainView(await load(request, id));
      writeAudit(db, {
        actor: actorOf(request),
        action: "create",
        entity: "stalwart_domain",
        recordId: 0,
        after: view,
      });
      return reply.code(201).send(view);
    },
  );

  r.patch(
    "/api/admin/domains/:id",
    {
      schema: {
        tags,
        summary: "Edit a domain",
        params: idParams,
        body: patchBody,
        response: { 200: domainSchema, ...adminErrors },
      },
    },
    async (request) => {
      const { id } = request.params;
      const before = toDomainView(await load(request, id));
      const { description, enabled } = request.body;
      await viaStalwart(() =>
        adminClient(request).set("x:Domain", {
          update: {
            [id]: {
              ...(description !== undefined ? { description } : {}),
              ...(enabled !== undefined ? { enable: enabled } : {}),
            },
          },
        }),
      );
      const after = toDomainView(await load(request, id));
      writeAudit(db, {
        actor: actorOf(request),
        action: "update",
        entity: "stalwart_domain",
        recordId: 0,
        before,
        after,
      });
      return after;
    },
  );

  r.delete(
    "/api/admin/domains/:id",
    {
      schema: {
        tags,
        summary: "Delete a domain (audited with a snapshot, no confirmation)",
        params: idParams,
        response: { 204: z.null(), ...adminErrors },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const snapshot = toDomainView(await load(request, id));
      const actor = actorOf(request);
      // The audit entry comes first: if it cannot be written, nothing is destroyed.
      writeAudit(db, {
        actor,
        action: "delete",
        entity: "stalwart_domain",
        recordId: 0,
        before: snapshot,
      });
      try {
        await viaStalwart(() =>
          adminClient(request).set("x:Domain", { destroy: [id] }),
        );
      } catch (error) {
        writeAudit(db, {
          actor,
          action: "update",
          entity: "stalwart_domain",
          recordId: 0,
          cause: `delete-failed:${id}`,
        });
        throw error;
      }
      return reply.code(204).send(null);
    },
  );
}
