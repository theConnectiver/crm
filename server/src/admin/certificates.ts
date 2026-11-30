import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import type { AcmeProvider, Certificate } from "../stalwart/admin/index.ts";
import { adminErrors } from "./domains.ts";
import { adminClient, viaStalwart } from "./shared.ts";

// TLS certificates and ACME providers (SV-System), read only. The PEM text and
// the private key are never asked for; the ACME account key is not either.

/** A certificate this close to its end is reported as expiring. */
export const EXPIRING_DAYS = 14;
const DAY_MS = 86_400_000;

const CERTIFICATE_PROPERTIES = [
  "issuer",
  "notValidBefore",
  "notValidAfter",
  "subjectAlternativeNames",
];
const ACME_PROPERTIES = [
  "description",
  "directory",
  "challengeType",
  "contact",
  "renewBefore",
  "reuseKey",
];

const certificateSchema = z.object({
  id: z.string(),
  issuer: z.string(),
  names: z.array(z.string()),
  notValidBefore: z.string(),
  notValidAfter: z.string(),
  /** Whole days left; negative once expired. */
  daysLeft: z.number(),
  status: z.enum(["valid", "expiring", "expired", "not-yet-valid"]),
});
const acmeSchema = z.object({
  id: z.string(),
  description: z.string(),
  directory: z.string(),
  challengeType: z.string(),
  contacts: z.array(z.string()),
  renewBefore: z.string(),
});
const responseSchema = z.object({
  certificates: z.array(certificateSchema),
  acmeProviders: z.array(acmeSchema),
});

export function toCertificateView(
  c: Partial<Certificate> & { id: string },
  now: number,
): z.infer<typeof certificateSchema> {
  const end = Date.parse(c.notValidAfter ?? "");
  const start = Date.parse(c.notValidBefore ?? "");
  const daysLeft = Math.floor((end - now) / DAY_MS);
  const status =
    end <= now
      ? "expired"
      : start > now
        ? "not-yet-valid"
        : daysLeft < EXPIRING_DAYS
          ? "expiring"
          : "valid";
  return {
    id: c.id,
    issuer: c.issuer ?? "",
    names: Object.keys(c.subjectAlternativeNames ?? {}).sort(),
    notValidBefore: c.notValidBefore ?? "",
    notValidAfter: c.notValidAfter ?? "",
    daysLeft,
    status,
  };
}

export const toAcmeView = (
  p: Partial<AcmeProvider> & { id: string },
): z.infer<typeof acmeSchema> => ({
  id: p.id,
  description: p.description ?? "",
  directory: p.directory ?? "",
  challengeType: p.challengeType ?? "",
  contacts: Object.keys(p.contact ?? {}).sort(),
  renewBefore: p.renewBefore ?? "",
});

export async function certificateRoutes(app: FastifyInstance): Promise<void> {
  applyPolicy(app, "super-admin");
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    "/api/admin/certificates",
    {
      schema: {
        tags: ["admin"],
        summary: "TLS certificates with their expiry, and the ACME providers",
        response: { 200: responseSchema, ...adminErrors },
      },
    },
    async (request) => {
      const admin = adminClient(request);
      const [certs, acme] = await viaStalwart(() =>
        Promise.all([
          admin.query("x:Certificate").then(({ ids }) =>
            admin.get("x:Certificate", ids, {
              properties: CERTIFICATE_PROPERTIES,
            }),
          ),
          admin
            .query("x:AcmeProvider")
            .then(({ ids }) =>
              admin.get("x:AcmeProvider", ids, { properties: ACME_PROPERTIES }),
            ),
        ]),
      );
      const at = Date.now();
      return {
        certificates: certs.list
          .map((c) => toCertificateView(c, at))
          .sort((a, b) => a.notValidAfter.localeCompare(b.notValidAfter)),
        acmeProviders: acme.list
          .map(toAcmeView)
          .sort((a, b) => a.description.localeCompare(b.description)),
      };
    },
  );
}
