import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import type {
  DmarcExternalReport,
  DmarcInternalReport,
  DmarcReport,
  TlsExternalReport,
  TlsInternalReport,
  TlsReport,
  WithId,
} from "../stalwart/admin/index.ts";
import { adminErrors, stalwartId } from "./domains.ts";
import { adminClient, notFound, viaStalwart } from "./shared.ts";

// DMARC aggregate reports and TLS-RPT reports (SV-System), read only.
// "received": reports other servers sent about our domains (external).
// "outgoing": reports this server built and has not delivered yet (internal).

const OBJECTS = {
  dmarc: {
    received: "x:DmarcExternalReport",
    outgoing: "x:DmarcInternalReport",
  },
  tls: { received: "x:TlsExternalReport", outgoing: "x:TlsInternalReport" },
} as const;

// Every input object is strict: an unknown key is a 400, never forwarded.
const params = z
  .object({
    family: z.enum(["dmarc", "tls"]),
    direction: z.enum(["received", "outgoing"]),
  })
  .strict();
const itemParams = z
  .object({
    family: z.enum(["dmarc", "tls"]),
    direction: z.enum(["received", "outgoing"]),
    id: stalwartId,
  })
  .strict();
const listQuery = z
  .object({
    limit: z.coerce.number().int().min(1).max(500).default(100),
    position: z.coerce.number().int().min(0).default(0),
  })
  .strict();

const summarySchema = z.object({
  id: z.string(),
  family: z.enum(["dmarc", "tls"]),
  direction: z.enum(["received", "outgoing"]),
  /** Reporting organization (received) or our own report builder (outgoing). */
  organization: z.string().nullable(),
  reportId: z.string(),
  /** Domain the report is about. */
  domain: z.string().nullable(),
  from: z.string().nullable(),
  subject: z.string().nullable(),
  /** Reception time (received) or creation time (outgoing). */
  at: z.string(),
  /** When an outgoing report will be sent. */
  deliverAt: z.string().nullable(),
  dateRangeStart: z.string(),
  dateRangeEnd: z.string(),
  /** Messages (DMARC) or sessions (TLS) that passed. */
  passed: z.number(),
  /** Messages (DMARC) or sessions (TLS) that failed. */
  failed: z.number(),
});
export type ReportSummary = z.infer<typeof summarySchema>;

const detailSchema = summarySchema.extend({
  /** DMARC: one row per source and result. */
  records: z.array(
    z.object({
      sourceIp: z.string().nullable(),
      count: z.number(),
      headerFrom: z.string(),
      envelopeFrom: z.string(),
      disposition: z.string(),
      dkim: z.string(),
      spf: z.string(),
    }),
  ),
  /** TLS-RPT: one row per policy. */
  policies: z.array(
    z.object({
      domain: z.string(),
      type: z.string(),
      mxHosts: z.array(z.string()),
      successful: z.number(),
      failed: z.number(),
      failureDetails: z.number(),
    }),
  ),
});

const listSchema = z.object({
  total: z.number(),
  items: z.array(summarySchema),
});

type Stored =
  | WithId<DmarcExternalReport>
  | WithId<DmarcInternalReport>
  | WithId<TlsExternalReport>
  | WithId<TlsInternalReport>;

const sortedUnique = (values: string[]) => [...new Set(values)].sort();

function dmarcTotals(report: DmarcReport) {
  let passed = 0;
  let failed = 0;
  for (const record of Object.values(report.records ?? {})) {
    // DMARC passes when either aligned mechanism passes.
    if (record.evaluatedDkim === "pass" || record.evaluatedSpf === "pass") {
      passed += record.count;
    } else failed += record.count;
  }
  return { passed, failed };
}

function tlsTotals(report: TlsReport) {
  let passed = 0;
  let failed = 0;
  for (const policy of Object.values(report.policies ?? {})) {
    passed += policy.totalSuccessfulSessions;
    failed += policy.totalFailedSessions;
  }
  return { passed, failed };
}

export function toReportSummary(
  family: "dmarc" | "tls",
  direction: "received" | "outgoing",
  row: Stored,
): ReportSummary {
  const received = direction === "received";
  const dmarc = family === "dmarc";
  const report = row.report as DmarcReport & TlsReport;
  const policyDomains = dmarc
    ? [report.policyDomain]
    : Object.values(report.policies ?? {}).map((p) => p.policyDomain);
  const external = row as WithId<DmarcExternalReport>;
  const internal = row as WithId<DmarcInternalReport>;
  return {
    id: row.id,
    family,
    direction,
    organization: (dmarc ? report.orgName : report.organizationName) ?? null,
    reportId: report.reportId,
    domain: received
      ? sortedUnique(policyDomains).join(", ") || null
      : internal.domain,
    from: received ? external.from : null,
    subject: received ? external.subject : null,
    at: received ? external.receivedAt : internal.createdAt,
    deliverAt: received ? null : internal.deliverAt,
    dateRangeStart: report.dateRangeStart,
    dateRangeEnd: report.dateRangeEnd,
    ...(dmarc ? dmarcTotals(report) : tlsTotals(report)),
  };
}

export function toReportDetail(
  family: "dmarc" | "tls",
  direction: "received" | "outgoing",
  row: Stored,
) {
  const report = row.report as DmarcReport & TlsReport;
  return {
    ...toReportSummary(family, direction, row),
    records: Object.values(report.records ?? {}).map((x) => ({
      sourceIp: x.sourceIp,
      count: x.count,
      headerFrom: x.headerFrom,
      envelopeFrom: x.envelopeFrom,
      disposition: x.evaluatedDisposition,
      dkim: x.evaluatedDkim,
      spf: x.evaluatedSpf,
    })),
    policies: Object.values(report.policies ?? {}).map((p) => ({
      domain: p.policyDomain,
      type: p.policyType,
      mxHosts: Object.keys(p.mxHosts ?? {}).sort(),
      successful: p.totalSuccessfulSessions,
      failed: p.totalFailedSessions,
      failureDetails: Object.keys(p.failureDetails ?? {}).length,
    })),
  };
}

/** DMARC and TLS-RPT reports, received and outgoing. Read only. */
export async function reportRoutes(app: FastifyInstance): Promise<void> {
  applyPolicy(app, "super-admin");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["admin"];

  r.get(
    "/api/admin/reports/:family/:direction",
    {
      schema: {
        tags,
        summary: "DMARC or TLS-RPT reports, newest first",
        params,
        querystring: listQuery,
        response: { 200: listSchema, ...adminErrors },
      },
    },
    async (request) => {
      const { family, direction } = request.params;
      const { limit, position } = request.query;
      const admin = adminClient(request);
      const name = OBJECTS[family][direction];
      const { ids, total } = await viaStalwart(() =>
        admin.query(name, { limit, position }),
      );
      const { list } = await viaStalwart(() => admin.get(name, ids));
      const items = (list as Stored[])
        .map((row) => toReportSummary(family, direction, row))
        .sort((a, b) => b.at.localeCompare(a.at));
      return { total: total ?? items.length, items };
    },
  );

  r.get(
    "/api/admin/reports/:family/:direction/:id",
    {
      schema: {
        tags,
        summary: "One DMARC or TLS-RPT report with its records or policies",
        params: itemParams,
        response: { 200: detailSchema, ...adminErrors },
      },
    },
    async (request) => {
      const { family, direction, id } = request.params;
      const { list } = await viaStalwart(() =>
        adminClient(request).get(OBJECTS[family][direction], [id]),
      );
      const row = list[0] as Stored | undefined;
      if (!row) throw notFound("Report");
      return toReportDetail(family, direction, row);
    },
  );
}
