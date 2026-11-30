import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { writeAudit } from "../audit.ts";
import { applyPolicy } from "../auth/policy.ts";
import type { Db } from "../db/open.ts";
import type {
  DkimSignature,
  DkimSignatureType,
  WithId,
} from "../stalwart/admin/index.ts";
import { adminErrors, stalwartId } from "./domains.ts";
import { adminClient, notFound, viaStalwart } from "./shared.ts";

const ALGORITHMS = {
  rsa: "Dkim1RsaSha256",
  ed25519: "Dkim1Ed25519Sha256",
} as const satisfies Record<string, DkimSignatureType>;

/** Properties read from Stalwart: everything the view needs, never `privateKey`. */
const DKIM_PROPERTIES = [
  "@type",
  "domainId",
  "selector",
  "stage",
  "createdAt",
  "publicKey",
];

const KEY_TYPE: Partial<Record<DkimSignatureType, "rsa" | "ed25519">> = {
  Dkim1RsaSha256: "rsa",
  Dkim1Ed25519Sha256: "ed25519",
};

export const dkimSchema = z.object({
  id: z.string(),
  domainId: z.string(),
  selector: z.string(),
  algorithm: z.string(),
  stage: z.string(),
  createdAt: z.string(),
  /** TXT record to publish; null for a key type the CRM does not publish. */
  dnsRecord: z
    .object({
      name: z.string(),
      type: z.literal("TXT"),
      value: z.string(),
      /** Zone-file line, long values split in 255-character strings. */
      text: z.string(),
    })
    .nullable(),
});
export type DkimView = z.infer<typeof dkimSchema>;

/** DNS TXT strings are limited to 255 characters: split, quote, join. */
const zoneString = (value: string): string =>
  (value.match(/.{1,255}/g) ?? [""]).map((s) => `"${s}"`).join(" ");

export function dkimDnsRecord(
  key: Pick<DkimSignature, "@type" | "selector" | "publicKey">,
  domainName: string,
): DkimView["dnsRecord"] {
  const type = KEY_TYPE[key["@type"]];
  if (!type) return null;
  const name = `${key.selector}._domainkey.${domainName}.`;
  const value = `v=DKIM1; k=${type}; p=${key.publicKey}`;
  return {
    name,
    type: "TXT",
    value,
    text: `${name} IN TXT ${zoneString(value)}`,
  };
}

/** Never carries the private key: it is not read from the Stalwart object. */
export function toDkimView(
  key: WithId<DkimSignature>,
  domainName: string,
): DkimView {
  return {
    id: key.id,
    domainId: key.domainId,
    selector: key.selector,
    algorithm: key["@type"],
    stage: key.stage,
    createdAt: key.createdAt,
    dnsRecord: dkimDnsRecord(key, domainName),
  };
}

const params = z.object({
  id: stalwartId,
});
const keyParams = params.extend({ keyId: stalwartId });
const createBody = z.object({
  algorithm: z.enum(["rsa", "ed25519"]).default("rsa"),
  selector: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/, "invalid DKIM selector")
    .optional(),
});

const today = () => new Date().toISOString().slice(0, 10).replaceAll("-", "");

/** DKIM keys of a domain: generate, show the DNS record, delete (AD1). */
export async function dkimRoutes(
  app: FastifyInstance,
  {
    db,
    actorOf,
  }: { db: Db; actorOf: (request: FastifyRequest) => string | null },
): Promise<void> {
  applyPolicy(app, "super-admin");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["admin"];

  const domainName = async (request: FastifyRequest, id: string) => {
    const { list } = await viaStalwart(() =>
      adminClient(request).get("x:Domain", [id], { properties: ["name"] }),
    );
    const name = list[0]?.name;
    if (!name) throw notFound("Domain");
    return name;
  };

  /** The keys of one domain; filtered here, whatever the server filters. */
  const keysOf = async (request: FastifyRequest, domainId: string) => {
    const admin = adminClient(request);
    const { list } = await viaStalwart(async () => {
      const { ids } = await admin.query("x:DkimSignature");
      return admin.get("x:DkimSignature", ids, {
        properties: DKIM_PROPERTIES,
      });
    });
    // `properties` leaves out the private key, so the objects are partial; the
    // properties read are all the view uses.
    return (list as WithId<DkimSignature>[]).filter(
      (k) => k.domainId === domainId,
    );
  };

  const loadKey = async (
    request: FastifyRequest,
    id: string,
    keyId: string,
  ) => {
    const key = (await keysOf(request, id)).find((k) => k.id === keyId);
    if (!key) throw notFound("DKIM key");
    return key;
  };

  r.get(
    "/api/admin/domains/:id/dkim",
    {
      schema: {
        tags,
        summary: "DKIM keys of a domain, with the DNS record of each",
        params,
        response: { 200: z.array(dkimSchema), ...adminErrors },
      },
    },
    async (request) => {
      const name = await domainName(request, request.params.id);
      const keys = await keysOf(request, request.params.id);
      return keys.map((k) => toDkimView(k, name));
    },
  );

  r.get(
    "/api/admin/domains/:id/dkim/:keyId",
    {
      schema: {
        tags,
        summary: "One DKIM key with its DNS record",
        params: keyParams,
        response: { 200: dkimSchema, ...adminErrors },
      },
    },
    async (request) => {
      const { id, keyId } = request.params;
      const name = await domainName(request, id);
      return toDkimView(await loadKey(request, id, keyId), name);
    },
  );

  r.post(
    "/api/admin/domains/:id/dkim",
    {
      schema: {
        tags,
        summary: "Generate a DKIM key (Stalwart creates the key pair)",
        params,
        body: createBody,
        response: { 201: dkimSchema, ...adminErrors },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const { algorithm, selector = `${algorithm}-${today()}` } = request.body;
      const name = await domainName(request, id);
      const { created } = await viaStalwart(() =>
        adminClient(request).set("x:DkimSignature", {
          create: {
            new: { "@type": ALGORITHMS[algorithm], domainId: id, selector },
          },
        }),
      );
      const keyId = created["new"]?.id;
      if (typeof keyId !== "string") throw notFound("Created DKIM key");
      const view = toDkimView(await loadKey(request, id, keyId), name);
      writeAudit(db, {
        actor: actorOf(request),
        action: "create",
        entity: "stalwart_dkim",
        recordId: 0,
        after: view,
      });
      return reply.code(201).send(view);
    },
  );

  r.delete(
    "/api/admin/domains/:id/dkim/:keyId",
    {
      schema: {
        tags,
        summary: "Delete a DKIM key (audited with a snapshot, no confirmation)",
        params: keyParams,
        response: { 204: z.null(), ...adminErrors },
      },
    },
    async (request, reply) => {
      const { id, keyId } = request.params;
      const name = await domainName(request, id);
      const snapshot = toDkimView(await loadKey(request, id, keyId), name);
      const actor = actorOf(request);
      writeAudit(db, {
        actor,
        action: "delete",
        entity: "stalwart_dkim",
        recordId: 0,
        before: snapshot,
      });
      try {
        await viaStalwart(() =>
          adminClient(request).set("x:DkimSignature", { destroy: [keyId] }),
        );
      } catch (error) {
        writeAudit(db, {
          actor,
          action: "update",
          entity: "stalwart_dkim",
          recordId: 0,
          cause: `delete-failed:${keyId}`,
        });
        throw error;
      }
      return reply.code(204).send(null);
    },
  );
}
