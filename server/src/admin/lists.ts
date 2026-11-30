import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { writeAudit } from "../audit.ts";
import { applyPolicy } from "../auth/policy.ts";
import type { Db } from "../db/open.ts";
import type { MailingList, WithId } from "../stalwart/admin/index.ts";
import { auditedCall } from "./audited.ts";
import { adminErrors, stalwartId } from "./domains.ts";
import { adminClient, notFound, viaStalwart } from "./shared.ts";

// Mailing lists (SV-Server): Stalwart's `x:MailingList`, whose members are
// plain email addresses (`recipients`, a set).

const LOCAL_PART = /^[a-z0-9]([a-z0-9._+-]{0,62}[a-z0-9])?$/;
/** No "/" or "~": the address becomes a key in a JMAP patch path. */
const ADDRESS = /^[a-z0-9._%+-]{1,64}@[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/;
/** Most members one list may hold through this API. */
export const MAX_RECIPIENTS = 1000;

const address = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .regex(ADDRESS, "must be an email address");
const description = z.string().max(200).nullable();

export const listSchema = z.object({
  id: z.string(),
  name: z.string(),
  emailAddress: z.string(),
  description: z.string().nullable(),
  domainId: z.string(),
  recipients: z.array(z.string()),
});
export type ListView = z.infer<typeof listSchema>;

export const toListView = (l: WithId<MailingList>): ListView => ({
  id: l.id,
  name: l.name,
  emailAddress: l.emailAddress,
  description: l.description,
  domainId: l.domainId,
  recipients: Object.keys(l.recipients ?? {}).sort(),
});

const patchPath = (key: string): string =>
  `recipients/${key.replaceAll("~", "~0").replaceAll("/", "~1")}`;

const idParams = z.strictObject({ id: stalwartId });
const recipientParams = idParams.extend({
  address: z.string().trim().toLowerCase().regex(ADDRESS),
});
const createBody = z.strictObject({
  name: z
    .string()
    .trim()
    .toLowerCase()
    .regex(LOCAL_PART, "must be the part of the address before the @"),
  domainId: stalwartId,
  description: description.optional(),
  recipients: z.array(address).max(MAX_RECIPIENTS).optional(),
});
const patchBody = z.strictObject({ description });
const addBody = z.strictObject({ address });

export async function listRoutes(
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
      adminClient(request).get("x:MailingList", [id]),
    );
    const found = list[0];
    if (!found) throw notFound("Mailing list");
    return found;
  };

  r.get(
    "/api/admin/lists",
    {
      schema: {
        tags,
        summary: "List the mailing lists with their members",
        response: { 200: z.array(listSchema), ...adminErrors },
      },
    },
    async (request) => {
      const admin = adminClient(request);
      const { list } = await viaStalwart(async () => {
        const { ids } = await admin.query("x:MailingList");
        return admin.get("x:MailingList", ids);
      });
      return list
        .map(toListView)
        .sort((a, b) => a.emailAddress.localeCompare(b.emailAddress));
    },
  );

  r.get(
    "/api/admin/lists/:id",
    {
      schema: {
        tags,
        summary: "One mailing list",
        params: idParams,
        response: { 200: listSchema, ...adminErrors },
      },
    },
    async (request) => toListView(await load(request, request.params.id)),
  );

  r.post(
    "/api/admin/lists",
    {
      schema: {
        tags,
        summary: "Create a mailing list",
        body: createBody,
        response: { 201: listSchema, ...adminErrors },
      },
    },
    async (request, reply) => {
      const { name, domainId, description: text, recipients } = request.body;
      const { created } = await viaStalwart(() =>
        adminClient(request).set("x:MailingList", {
          create: {
            new: {
              name,
              domainId,
              ...(text !== undefined ? { description: text } : {}),
              ...(recipients
                ? {
                    recipients: Object.fromEntries(
                      recipients.map((a) => [a, true as const]),
                    ),
                  }
                : {}),
            },
          },
        }),
      );
      const id = created["new"]?.id;
      if (typeof id !== "string") throw notFound("Created mailing list");
      const view = toListView(await load(request, id));
      writeAudit(db, {
        actor: actorOf(request),
        action: "create",
        entity: "stalwart_list",
        recordId: 0,
        after: view,
      });
      return reply.code(201).send(view);
    },
  );

  r.patch(
    "/api/admin/lists/:id",
    {
      schema: {
        tags,
        summary: "Edit the description of a mailing list",
        params: idParams,
        body: patchBody,
        response: { 200: listSchema, ...adminErrors },
      },
    },
    async (request) => {
      const { id } = request.params;
      const before = toListView(await load(request, id));
      await viaStalwart(() =>
        adminClient(request).set("x:MailingList", {
          update: { [id]: { description: request.body.description } },
        }),
      );
      const after = toListView(await load(request, id));
      writeAudit(db, {
        actor: actorOf(request),
        action: "update",
        entity: "stalwart_list",
        recordId: 0,
        before,
        after,
      });
      return after;
    },
  );

  r.post(
    "/api/admin/lists/:id/recipients",
    {
      schema: {
        tags,
        summary: "Add a member to a mailing list",
        params: idParams,
        body: addBody,
        response: { 200: listSchema, ...adminErrors },
      },
    },
    async (request) => {
      const { id } = request.params;
      const before = toListView(await load(request, id));
      await viaStalwart(() =>
        adminClient(request).set("x:MailingList", {
          update: { [id]: { [patchPath(request.body.address)]: true } },
        }),
      );
      const after = toListView(await load(request, id));
      writeAudit(db, {
        actor: actorOf(request),
        action: "update",
        entity: "stalwart_list",
        recordId: 0,
        cause: `recipient-added:${request.body.address}`,
        before,
        after,
      });
      return after;
    },
  );

  r.delete(
    "/api/admin/lists/:id/recipients/:address",
    {
      schema: {
        tags,
        summary: "Remove a member from a mailing list (audited first)",
        params: recipientParams,
        response: { 200: listSchema, ...adminErrors },
      },
    },
    async (request) => {
      const { id, address: member } = request.params;
      const before = toListView(await load(request, id));
      if (!before.recipients.includes(member)) throw notFound("Recipient");
      await auditedCall(
        db,
        {
          actor: actorOf(request),
          action: "update",
          entity: "stalwart_list",
          subject: `${id}/${member}`,
          cause: `recipient-removed:${member}`,
          before,
        },
        () =>
          viaStalwart(() =>
            adminClient(request).set("x:MailingList", {
              update: { [id]: { [patchPath(member)]: null } },
            }),
          ),
      );
      return toListView(await load(request, id));
    },
  );

  r.delete(
    "/api/admin/lists/:id",
    {
      schema: {
        tags,
        summary: "Delete a mailing list (audited first, with a snapshot)",
        params: idParams,
        response: { 204: z.null(), ...adminErrors },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const snapshot = toListView(await load(request, id));
      await auditedCall(
        db,
        {
          actor: actorOf(request),
          action: "delete",
          entity: "stalwart_list",
          subject: id,
          before: snapshot,
        },
        () =>
          viaStalwart(() =>
            adminClient(request).set("x:MailingList", { destroy: [id] }),
          ),
      );
      return reply.code(204).send(null);
    },
  );
}
