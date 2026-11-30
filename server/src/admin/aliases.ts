import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { writeAudit } from "../audit.ts";
import { applyPolicy } from "../auth/policy.ts";
import type { Db } from "../db/open.ts";
import { HttpError } from "../errors.ts";
import type { Account, EmailAlias, WithId } from "../stalwart/admin/index.ts";
import { auditedCall } from "./audited.ts";
import { adminErrors, stalwartId } from "./domains.ts";
import { adminClient, notFound, viaStalwart } from "./shared.ts";

// Email aliases of accounts and groups, and groups themselves (SV-Server).
// Stalwart keeps an alias inside its owner (`aliases`, a keyed map) and a group
// as an account of type "Group"; a user joins a group through `memberGroupIds`.

const LOCAL_PART = /^[a-z0-9]([a-z0-9._+-]{0,62}[a-z0-9])?$/;
const name = z
  .string()
  .trim()
  .toLowerCase()
  .regex(LOCAL_PART, "must be the part of the address before the @");
const description = z.string().max(200).nullable();

export const aliasSchema = z.object({
  key: z.string(),
  name: z.string(),
  domainId: z.string(),
  address: z.string().nullable(),
  enabled: z.boolean(),
  description: z.string().nullable(),
});
export type AliasView = z.infer<typeof aliasSchema>;

const memberSchema = z.object({
  id: z.string(),
  name: z.string(),
  emailAddress: z.string(),
});
export const groupSchema = z.object({
  id: z.string(),
  name: z.string(),
  emailAddress: z.string(),
  description: z.string().nullable(),
  domainId: z.string(),
  createdAt: z.string(),
  aliases: z.array(aliasSchema),
  members: z.array(memberSchema),
});
export type GroupView = z.infer<typeof groupSchema>;

/** The key of a new entry of a keyed map: one above the highest numeric key. */
const nextKey = (keys: string[]): string =>
  String(Math.max(-1, ...keys.map(Number).filter(Number.isInteger)) + 1);

type Domains = Map<string, string>;

const toAlias = (
  key: string,
  alias: EmailAlias,
  domains: Domains,
): AliasView => {
  const domain = domains.get(alias.domainId);
  return {
    key,
    name: alias.name,
    domainId: alias.domainId,
    address: domain ? `${alias.name}@${domain}` : null,
    enabled: alias.enable,
    description: alias.description,
  };
};

const aliasesOf = (
  owner: { aliases?: Record<string, EmailAlias> },
  domains: Domains,
): AliasView[] =>
  Object.entries(owner.aliases ?? {})
    .map(([key, alias]) => toAlias(key, alias, domains))
    .sort((a, b) => Number(a.key) - Number(b.key));

const idParams = z.strictObject({ id: stalwartId });
const aliasParams = idParams.extend({ key: z.string().regex(/^\d{1,9}$/) });
const memberParams = idParams.extend({ accountId: stalwartId });
const createAlias = z.strictObject({
  name,
  domainId: stalwartId,
  description: description.optional(),
});
const patchAlias = z
  .strictObject({
    enabled: z.boolean().optional(),
    description: description.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "at least one field is required");
const createGroup = z.strictObject({
  name,
  domainId: stalwartId,
  description: description.optional(),
});
const patchGroup = z
  .strictObject({ description })
  .refine((v) => v.description !== undefined, "description is required");
const addMember = z.strictObject({ accountId: stalwartId });

export async function aliasRoutes(
  app: FastifyInstance,
  {
    db,
    actorOf,
  }: { db: Db; actorOf: (request: FastifyRequest) => string | null },
): Promise<void> {
  applyPolicy(app, "super-admin");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["admin"];

  const domainNames = async (request: FastifyRequest): Promise<Domains> => {
    const admin = adminClient(request);
    const { list } = await viaStalwart(async () => {
      const { ids } = await admin.query("x:Domain");
      return admin.get("x:Domain", ids, { properties: ["name"] });
    });
    return new Map(list.map((d) => [d.id, String(d.name)]));
  };

  const loadAccount = async (request: FastifyRequest, id: string) => {
    const { list } = await viaStalwart(() =>
      adminClient(request).get("x:Account", [id]),
    );
    const found = list[0];
    if (!found) throw notFound("Account");
    return found;
  };
  const loadGroup = async (request: FastifyRequest, id: string) => {
    const found = await loadAccount(request, id);
    if (found["@type"] !== "Group") throw notFound("Group");
    return found;
  };
  /** Accounts that are members of the group: users that list it. */
  const membersOf = (all: WithId<Account>[], groupId: string) =>
    all
      .filter(
        (a) => a["@type"] === "User" && a.memberGroupIds?.[groupId] === true,
      )
      .map((a) => ({
        id: a.id,
        name: a.name,
        emailAddress: a.emailAddress,
      }))
      .sort((a, b) => a.emailAddress.localeCompare(b.emailAddress));
  const allAccounts = async (request: FastifyRequest) => {
    const admin = adminClient(request);
    const { list } = await viaStalwart(async () => {
      const { ids } = await admin.query("x:Account");
      return admin.get("x:Account", ids);
    });
    return list;
  };
  const groupView = async (
    request: FastifyRequest,
    group: WithId<Account>,
    all?: WithId<Account>[],
    domains?: Domains,
  ): Promise<GroupView> => ({
    id: group.id,
    name: group.name,
    emailAddress: group.emailAddress,
    description: group.description,
    domainId: group.domainId,
    createdAt: group.createdAt,
    aliases: aliasesOf(group, domains ?? (await domainNames(request))),
    members: membersOf(all ?? (await allAccounts(request)), group.id),
  });

  // ---- Aliases of an account or a group ----------------------------------

  r.get(
    "/api/admin/accounts/:id/aliases",
    {
      schema: {
        tags,
        summary: "Email aliases of an account or a group",
        params: idParams,
        response: { 200: z.array(aliasSchema), ...adminErrors },
      },
    },
    async (request) =>
      aliasesOf(
        await loadAccount(request, request.params.id),
        await domainNames(request),
      ),
  );

  r.post(
    "/api/admin/accounts/:id/aliases",
    {
      schema: {
        tags,
        summary: "Add an email alias to an account or a group",
        params: idParams,
        body: createAlias,
        response: { 201: aliasSchema, ...adminErrors },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const { name: local, domainId, description: text } = request.body;
      const owner = await loadAccount(request, id);
      const domains = await domainNames(request);
      if (!domains.has(domainId)) throw new HttpError(422, "Unknown domain.");
      const key = nextKey(Object.keys(owner.aliases ?? {}));
      await viaStalwart(() =>
        adminClient(request).set("x:Account", {
          update: {
            [id]: {
              [`aliases/${key}`]: {
                name: local,
                domainId,
                enable: true,
                ...(text !== undefined ? { description: text } : {}),
              },
            },
          },
        }),
      );
      const view = toAlias(
        key,
        {
          name: local,
          domainId,
          enable: true,
          description: text ?? null,
        },
        domains,
      );
      writeAudit(db, {
        actor: actorOf(request),
        action: "create",
        entity: "stalwart_alias",
        recordId: 0,
        after: { accountId: id, ...view },
      });
      return reply.code(201).send(view);
    },
  );

  r.patch(
    "/api/admin/accounts/:id/aliases/:key",
    {
      schema: {
        tags,
        summary: "Enable, disable or describe an email alias",
        params: aliasParams,
        body: patchAlias,
        response: { 200: aliasSchema, ...adminErrors },
      },
    },
    async (request) => {
      const { id, key } = request.params;
      const { enabled, description: text } = request.body;
      const owner = await loadAccount(request, id);
      const current = owner.aliases?.[key];
      if (!current) throw notFound("Alias");
      const domains = await domainNames(request);
      const patch: Record<string, unknown> = {};
      if (enabled !== undefined) patch[`aliases/${key}/enable`] = enabled;
      if (text !== undefined) patch[`aliases/${key}/description`] = text;
      await viaStalwart(() =>
        adminClient(request).set("x:Account", { update: { [id]: patch } }),
      );
      const after = toAlias(
        key,
        {
          ...current,
          ...(enabled !== undefined ? { enable: enabled } : {}),
          ...(text !== undefined ? { description: text } : {}),
        },
        domains,
      );
      writeAudit(db, {
        actor: actorOf(request),
        action: "update",
        entity: "stalwart_alias",
        recordId: 0,
        before: { accountId: id, ...toAlias(key, current, domains) },
        after: { accountId: id, ...after },
      });
      return after;
    },
  );

  r.delete(
    "/api/admin/accounts/:id/aliases/:key",
    {
      schema: {
        tags,
        summary: "Remove an email alias (audited first)",
        params: aliasParams,
        response: { 204: z.null(), ...adminErrors },
      },
    },
    async (request, reply) => {
      const { id, key } = request.params;
      const owner = await loadAccount(request, id);
      const current = owner.aliases?.[key];
      if (!current) throw notFound("Alias");
      const snapshot = {
        accountId: id,
        ...toAlias(key, current, await domainNames(request)),
      };
      await auditedCall(
        db,
        {
          actor: actorOf(request),
          action: "delete",
          entity: "stalwart_alias",
          subject: `${id}/${key}`,
          before: snapshot,
        },
        () =>
          viaStalwart(() =>
            adminClient(request).set("x:Account", {
              update: { [id]: { [`aliases/${key}`]: null } },
            }),
          ),
      );
      return reply.code(204).send(null);
    },
  );

  // ---- Groups -------------------------------------------------------------

  r.get(
    "/api/admin/groups",
    {
      schema: {
        tags,
        summary: "List the groups with their members and aliases",
        response: { 200: z.array(groupSchema), ...adminErrors },
      },
    },
    async (request) => {
      const all = await allAccounts(request);
      const domains = await domainNames(request);
      const groups = all.filter((a) => a["@type"] === "Group");
      const views = await Promise.all(
        groups.map((g) => groupView(request, g, all, domains)),
      );
      return views.sort((a, b) => a.emailAddress.localeCompare(b.emailAddress));
    },
  );

  r.get(
    "/api/admin/groups/:id",
    {
      schema: {
        tags,
        summary: "One group",
        params: idParams,
        response: { 200: groupSchema, ...adminErrors },
      },
    },
    async (request) =>
      groupView(request, await loadGroup(request, request.params.id)),
  );

  r.post(
    "/api/admin/groups",
    {
      schema: {
        tags,
        summary: "Create a group",
        body: createGroup,
        response: { 201: groupSchema, ...adminErrors },
      },
    },
    async (request, reply) => {
      const { name: local, domainId, description: text } = request.body;
      const { created } = await viaStalwart(() =>
        adminClient(request).set("x:Account", {
          create: {
            new: {
              "@type": "Group",
              name: local,
              domainId,
              ...(text !== undefined ? { description: text } : {}),
            },
          },
        }),
      );
      const id = created["new"]?.id;
      if (typeof id !== "string") throw notFound("Created group");
      const view = await groupView(request, await loadGroup(request, id));
      writeAudit(db, {
        actor: actorOf(request),
        action: "create",
        entity: "stalwart_group",
        recordId: 0,
        after: view,
      });
      return reply.code(201).send(view);
    },
  );

  r.patch(
    "/api/admin/groups/:id",
    {
      schema: {
        tags,
        summary: "Edit the description of a group",
        params: idParams,
        body: patchGroup,
        response: { 200: groupSchema, ...adminErrors },
      },
    },
    async (request) => {
      const { id } = request.params;
      const before = await groupView(request, await loadGroup(request, id));
      await viaStalwart(() =>
        adminClient(request).set("x:Account", {
          update: { [id]: { description: request.body.description } },
        }),
      );
      const after = await groupView(request, await loadGroup(request, id));
      writeAudit(db, {
        actor: actorOf(request),
        action: "update",
        entity: "stalwart_group",
        recordId: 0,
        before,
        after,
      });
      return after;
    },
  );

  r.post(
    "/api/admin/groups/:id/members",
    {
      schema: {
        tags,
        summary: "Add a user account to a group",
        params: idParams,
        body: addMember,
        response: { 200: groupSchema, ...adminErrors },
      },
    },
    async (request) => {
      const { id } = request.params;
      const { accountId } = request.body;
      const group = await loadGroup(request, id);
      const user = await loadAccount(request, accountId);
      if (user["@type"] !== "User") throw new HttpError(422, "Not a user.");
      await viaStalwart(() =>
        adminClient(request).set("x:Account", {
          update: { [accountId]: { [`memberGroupIds/${id}`]: true } },
        }),
      );
      const after = await groupView(request, group);
      writeAudit(db, {
        actor: actorOf(request),
        action: "update",
        entity: "stalwart_group",
        recordId: 0,
        cause: `member-added:${accountId}`,
        after,
      });
      return after;
    },
  );

  r.delete(
    "/api/admin/groups/:id/members/:accountId",
    {
      schema: {
        tags,
        summary: "Remove a user account from a group (audited first)",
        params: memberParams,
        response: { 200: groupSchema, ...adminErrors },
      },
    },
    async (request) => {
      const { id, accountId } = request.params;
      const group = await loadGroup(request, id);
      const before = await groupView(request, group);
      if (!before.members.some((m) => m.id === accountId)) {
        throw notFound("Group member");
      }
      await auditedCall(
        db,
        {
          actor: actorOf(request),
          action: "update",
          entity: "stalwart_group",
          subject: `${id}/member/${accountId}`,
          cause: `member-removed:${accountId}`,
          before,
        },
        () =>
          viaStalwart(() =>
            adminClient(request).set("x:Account", {
              update: { [accountId]: { [`memberGroupIds/${id}`]: null } },
            }),
          ),
      );
      return groupView(request, group);
    },
  );

  r.delete(
    "/api/admin/groups/:id",
    {
      schema: {
        tags,
        summary: "Delete a group (audited first, with a snapshot)",
        params: idParams,
        response: { 204: z.null(), ...adminErrors },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const snapshot = await groupView(request, await loadGroup(request, id));
      await auditedCall(
        db,
        {
          actor: actorOf(request),
          action: "delete",
          entity: "stalwart_group",
          subject: id,
          before: snapshot,
        },
        () =>
          viaStalwart(() =>
            adminClient(request).set("x:Account", { destroy: [id] }),
          ),
      );
      return reply.code(204).send(null);
    },
  );
}
