import { isIP } from "node:net";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { writeAudit } from "../audit.ts";
import { applyPolicy } from "../auth/policy.ts";
import type { Db } from "../db/open.ts";
import { adminErrors, stalwartId } from "./domains.ts";
import { adminClient, notFound, viaStalwart } from "./shared.ts";

// Always-allow and always-block lists (SV-System). Two kinds:
// - senders, kept per account by Stalwart (`x:SafeSender`, `x:BlockedSender`);
// - IP addresses and networks, server-wide (`x:AllowedIp`, `x:BlockedIp`).

const SENDER_OBJECTS = {
  allow: "x:SafeSender",
  block: "x:BlockedSender",
} as const;
const IP_OBJECTS = { allow: "x:AllowedIp", block: "x:BlockedIp" } as const;

const listParam = z.enum(["allow", "block"]);

/** An address (`a@b.example`) or a domain written `@b.example`. */
const senderAddress = z
  .string()
  .trim()
  .toLowerCase()
  .max(255)
  .regex(
    /^[^\s@]*@[^\s@]+\.[^\s@]+$/,
    "must be an address or a domain written @example.org",
  );

/** A single IP address or a CIDR network. */
const isIpNetwork = (value: string): boolean => {
  const [ip, prefix, ...rest] = value.split("/");
  const family = isIP(ip ?? "");
  if (rest.length > 0 || family === 0) return false;
  if (prefix === undefined) return true;
  return (
    /^\d{1,3}$/.test(prefix) && Number(prefix) <= (family === 4 ? 32 : 128)
  );
};
const ipAddress = z
  .string()
  .trim()
  .max(64)
  .refine(isIpNetwork, "must be an IP address or a CIDR network");

export const senderSchema = z.object({
  id: z.string(),
  address: z.string(),
});
export const ipEntrySchema = z.object({
  id: z.string(),
  address: z.string(),
  createdAt: z.string(),
  expiresAt: z.string().nullable(),
  /** Free text for an allowed address; Stalwart's own reason for a blocked one. */
  reason: z.string().nullable(),
});
type IpEntry = z.infer<typeof ipEntrySchema>;

// Every input object is strict: an unknown key is a 400, never forwarded.
const senderParams = z
  .object({ accountId: stalwartId, list: listParam })
  .strict();
const senderItemParams = z
  .object({ accountId: stalwartId, list: listParam, id: stalwartId })
  .strict();
const ipParams = z.object({ list: listParam }).strict();
const ipItemParams = z.object({ list: listParam, id: stalwartId }).strict();
const ipBody = z
  .object({
    address: ipAddress,
    expiresAt: z.iso.datetime().nullable().optional(),
    reason: z.string().trim().max(200).optional(),
  })
  .strict();
const senderBody = z.object({ address: senderAddress }).strict();

export async function spamListRoutes(
  app: FastifyInstance,
  {
    db,
    actorOf,
  }: { db: Db; actorOf: (request: FastifyRequest) => string | null },
): Promise<void> {
  applyPolicy(app, "super-admin");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["admin"];

  /** Senders are kept per account: an unknown account is a 404. */
  const requireAccount = async (request: FastifyRequest, accountId: string) => {
    const { list } = await viaStalwart(() =>
      adminClient(request).get("x:Account", [accountId], {
        properties: ["name"],
      }),
    );
    if (!list[0]) throw notFound("Account");
  };

  const senders = async (
    request: FastifyRequest,
    accountId: string,
    list: "allow" | "block",
  ) => {
    const admin = adminClient(request);
    const name = SENDER_OBJECTS[list];
    const { list: rows } = await viaStalwart(async () => {
      const { ids } = await admin.query(name, { accountId });
      return admin.get(name, ids, { accountId });
    });
    return rows
      .map(({ id, address }) => ({ id, address }))
      .sort((a, b) => a.address.localeCompare(b.address));
  };

  r.get(
    "/api/admin/spam/accounts/:accountId/senders/:list",
    {
      schema: {
        tags,
        summary: "Always-allow or always-block senders of one account",
        params: senderParams,
        response: { 200: z.array(senderSchema), ...adminErrors },
      },
    },
    async (request) => {
      const { accountId, list } = request.params;
      await requireAccount(request, accountId);
      return senders(request, accountId, list);
    },
  );

  r.post(
    "/api/admin/spam/accounts/:accountId/senders/:list",
    {
      schema: {
        tags,
        summary: "Add a sender to an always-allow or always-block list",
        params: senderParams,
        body: senderBody,
        response: { 201: senderSchema, ...adminErrors },
      },
    },
    async (request, reply) => {
      const { accountId, list } = request.params;
      const { address } = request.body;
      await requireAccount(request, accountId);
      const { created } = await viaStalwart(() =>
        adminClient(request).set(SENDER_OBJECTS[list], {
          accountId,
          create: { new: { address } },
        }),
      );
      const id = created["new"]?.id;
      if (typeof id !== "string") throw notFound("Created sender");
      const view = { id, address };
      writeAudit(db, {
        actor: actorOf(request),
        action: "create",
        entity: `stalwart_spam_${list}_sender`,
        recordId: 0,
        after: { accountId, ...view },
      });
      return reply.code(201).send(view);
    },
  );

  r.delete(
    "/api/admin/spam/accounts/:accountId/senders/:list/:id",
    {
      schema: {
        tags,
        summary: "Remove a sender from an always-allow or always-block list",
        params: senderItemParams,
        response: { 204: z.null(), ...adminErrors },
      },
    },
    async (request, reply) => {
      const { accountId, list, id } = request.params;
      await requireAccount(request, accountId);
      const snapshot = (await senders(request, accountId, list)).find(
        (s) => s.id === id,
      );
      if (!snapshot) throw notFound("Sender");
      const actor = actorOf(request);
      // The audit entry comes first: if it cannot be written, nothing is removed.
      writeAudit(db, {
        actor,
        action: "delete",
        entity: `stalwart_spam_${list}_sender`,
        recordId: 0,
        before: { accountId, ...snapshot },
      });
      try {
        await viaStalwart(() =>
          adminClient(request).set(SENDER_OBJECTS[list], {
            accountId,
            destroy: [id],
          }),
        );
      } catch (error) {
        writeAudit(db, {
          actor,
          action: "update",
          entity: `stalwart_spam_${list}_sender`,
          recordId: 0,
          cause: `delete-failed:${id}`,
        });
        throw error;
      }
      return reply.code(204).send(null);
    },
  );

  const ipEntries = async (
    request: FastifyRequest,
    list: "allow" | "block",
  ): Promise<IpEntry[]> => {
    const admin = adminClient(request);
    const name = IP_OBJECTS[list];
    const { list: rows } = await viaStalwart(async () => {
      const { ids } = await admin.query(name);
      return admin.get(name, ids);
    });
    return rows
      .map((row) => ({
        id: row.id,
        address: row.address,
        createdAt: row.createdAt,
        expiresAt: row.expiresAt,
        reason: row.reason,
      }))
      .sort((a, b) => a.address.localeCompare(b.address));
  };

  r.get(
    "/api/admin/spam/ips/:list",
    {
      schema: {
        tags,
        summary: "Server-wide always-allow or always-block IP addresses",
        params: ipParams,
        response: { 200: z.array(ipEntrySchema), ...adminErrors },
      },
    },
    async (request) => ipEntries(request, request.params.list),
  );

  r.post(
    "/api/admin/spam/ips/:list",
    {
      schema: {
        tags,
        summary: "Add an IP address or network to an allow or block list",
        params: ipParams,
        body: ipBody,
        response: { 201: ipEntrySchema, ...adminErrors },
      },
    },
    async (request, reply) => {
      const { list } = request.params;
      const { address, expiresAt, reason } = request.body;
      const admin = adminClient(request);
      const { created } = await viaStalwart(() =>
        list === "allow"
          ? admin.set("x:AllowedIp", {
              create: {
                new: {
                  address,
                  ...(expiresAt !== undefined ? { expiresAt } : {}),
                  ...(reason !== undefined ? { reason } : {}),
                },
              },
            })
          : // The reason of a blocked address is Stalwart's own list: manual.
            admin.set("x:BlockedIp", {
              create: {
                new: {
                  address,
                  reason: "manual",
                  ...(expiresAt !== undefined ? { expiresAt } : {}),
                },
              },
            }),
      );
      const id = created["new"]?.id;
      if (typeof id !== "string") throw notFound("Created entry");
      const view = (await ipEntries(request, list)).find((e) => e.id === id);
      if (!view) throw notFound("Created entry");
      writeAudit(db, {
        actor: actorOf(request),
        action: "create",
        entity: `stalwart_spam_${list}_ip`,
        recordId: 0,
        after: view,
      });
      return reply.code(201).send(view);
    },
  );

  r.delete(
    "/api/admin/spam/ips/:list/:id",
    {
      schema: {
        tags,
        summary: "Remove an IP address or network from an allow or block list",
        params: ipItemParams,
        response: { 204: z.null(), ...adminErrors },
      },
    },
    async (request, reply) => {
      const { list, id } = request.params;
      const snapshot = (await ipEntries(request, list)).find(
        (e) => e.id === id,
      );
      if (!snapshot) throw notFound("Entry");
      const actor = actorOf(request);
      writeAudit(db, {
        actor,
        action: "delete",
        entity: `stalwart_spam_${list}_ip`,
        recordId: 0,
        before: snapshot,
      });
      try {
        await viaStalwart(() =>
          adminClient(request).set(IP_OBJECTS[list], { destroy: [id] }),
        );
      } catch (error) {
        writeAudit(db, {
          actor,
          action: "update",
          entity: `stalwart_spam_${list}_ip`,
          recordId: 0,
          cause: `delete-failed:${id}`,
        });
        throw error;
      }
      return reply.code(204).send(null);
    },
  );
}
