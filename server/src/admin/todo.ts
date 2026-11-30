import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import { parseZone } from "./dns.ts";
import { adminErrors } from "./domains.ts";
import { readQueue, toQueueItem, QUEUE_SCAN_LIMIT } from "./queue.ts";
import { adminClient, viaStalwart } from "./shared.ts";

// "À traiter" (SV-Server): what the super-admin has to look at, computed from
// Stalwart on each call. Nothing is stored. The UI translates by `kind`.

/** Temporary failures retried this many times are reported as stuck. */
export const STUCK_RETRIES = 3;

export const TODO_KINDS = [
  "domain-without-dkim",
  "domain-without-mx",
  "queue-failed",
  "queue-stuck",
] as const;

const itemSchema = z.object({
  kind: z.enum(TODO_KINDS),
  severity: z.enum(["warning", "error"]),
  /** Id of the domain or of the queued message. */
  subjectId: z.string(),
  /** Domain name, or sender of the message. */
  label: z.string(),
  detail: z.string(),
});
export type TodoItem = z.infer<typeof itemSchema>;
const responseSchema = z.object({
  items: z.array(itemSchema),
  /** True when the queue holds more entries than were read. */
  partial: z.boolean(),
});

export async function todoRoutes(app: FastifyInstance): Promise<void> {
  applyPolicy(app, "super-admin");
  const r = app.withTypeProvider<ZodTypeProvider>();

  const domainsToDo = async (request: FastifyRequest): Promise<TodoItem[]> => {
    const admin = adminClient(request);
    const { domains, keys } = await viaStalwart(async () => {
      const { ids } = await admin.query("x:Domain");
      const domains = await admin.get("x:Domain", ids, {
        properties: ["name", "enable", "dnsZoneFile"],
      });
      const k = await admin.query("x:DkimSignature");
      const keys = await admin.get("x:DkimSignature", k.ids, {
        properties: ["domainId"],
      });
      return { domains: domains.list, keys: keys.list };
    });
    const withKey = new Set(keys.map((k) => k.domainId));
    const items: TodoItem[] = [];
    for (const d of domains) {
      if (d.enable === false) continue;
      const name = String(d.name);
      if (!withKey.has(d.id)) {
        items.push({
          kind: "domain-without-dkim",
          severity: "warning",
          subjectId: d.id,
          label: name,
          detail: "No DKIM key: outgoing mail from this domain is not signed.",
        });
      }
      const records = parseZone(d.dnsZoneFile ?? "", name);
      if (!records.some((x) => x.kind === "mx")) {
        items.push({
          kind: "domain-without-mx",
          severity: "warning",
          subjectId: d.id,
          label: name,
          detail:
            "The zone has no MX record: nothing to publish for incoming mail.",
        });
      }
    }
    return items;
  };

  r.get(
    "/api/admin/todo",
    {
      schema: {
        tags: ["admin"],
        summary:
          "Items to handle: domains without DKIM or MX, refused or stuck queue messages",
        response: { 200: responseSchema, ...adminErrors },
      },
    },
    async (request) => {
      const items = await domainsToDo(request);
      const { items: queue, total } = await readQueue(request);
      for (const message of queue.map(toQueueItem)) {
        if (message.state === "failed") {
          items.push({
            kind: "queue-failed",
            severity: "error",
            subjectId: message.id,
            label: message.returnPath,
            detail:
              "A recipient was refused for good; the message stays queued.",
          });
        } else if (
          message.recipients.some(
            (x) =>
              x.status === "TemporaryFailure" && x.retryCount >= STUCK_RETRIES,
          )
        ) {
          items.push({
            kind: "queue-stuck",
            severity: "warning",
            subjectId: message.id,
            label: message.returnPath,
            detail: `Delivery failed ${STUCK_RETRIES} times or more and is still retried.`,
          });
        }
      }
      return { items, partial: total > QUEUE_SCAN_LIMIT };
    },
  );
}
