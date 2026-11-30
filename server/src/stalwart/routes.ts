import type { FastifyInstance, FastifyReply } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { errorBodySchema, HttpError } from "../errors.ts";
import { operatorActor } from "../auth/operator.ts";
import type { Db } from "../db/open.ts";
import { stalwartAs } from "./admin/index.ts";
import { JmapError } from "./errors.ts";
import { migrateToSharedBook } from "./migrateBook.ts";
import type { Mirror } from "./sync.ts";

const result = z.record(z.string(), z.unknown());
const errors = {
  401: errorBodySchema,
  403: errorBodySchema,
  429: errorBodySchema,
  500: errorBodySchema,
  503: errorBodySchema,
};

const CONTACT_PATH = /^\/api\/contacts(\/\d+)?$/;
const WRITES = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** 503 with a retry hint: Stalwart cannot be reached right now. */
export function unavailable(
  reply: FastifyReply,
  retryAfterSeconds: number,
  what: string,
): never {
  void reply.header("retry-after", String(retryAfterSeconds));
  throw new HttpError(
    503,
    `${what} Stalwart is unavailable. Try again in ${retryAfterSeconds} seconds.`,
  );
}

/**
 * While Stalwart is down, a write to a contact answers 503 (it could not reach
 * Stalwart, which owns contacts). Reads, notes, tasks and every CRM-only field
 * keep working. Call it before the routes, after the guard.
 */
export function registerContactWriteGate(
  app: FastifyInstance,
  mirror: Mirror | null,
): void {
  if (!mirror) return;
  app.addHook("onRequest", async (request, reply) => {
    const path = request.url.split("?")[0] ?? "";
    if (
      WRITES.has(request.method) &&
      CONTACT_PATH.test(path) &&
      mirror.isDown()
    ) {
      unavailable(
        reply,
        mirror.retryAfterSeconds,
        "Contact changes are not saved right now.",
      );
    }
  });
}

/** Sync state and the operator commands. Protected by the guard like any /api route. */
export async function syncRoutes(
  app: FastifyInstance,
  { mirror, db }: { mirror: Mirror | null; db: Db },
): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["sync"];

  // A failed run is already counted in the sync state; here it becomes a 503.
  async function run<T>(reply: FastifyReply, fn: (m: Mirror) => Promise<T>) {
    if (!mirror) throw new HttpError(503, "Stalwart sync is not configured.");
    try {
      return await fn(mirror);
    } catch (error) {
      if (error instanceof JmapError) {
        return unavailable(
          reply,
          mirror.retryAfterSeconds,
          "The command failed.",
        );
      }
      throw error;
    }
  }

  r.get(
    "/api/sync/status",
    {
      schema: {
        tags,
        summary: "State of the Stalwart contact mirror",
        description:
          "`stalwart` is up, down or unknown; `drift` is the last comparison (ids and field names only).",
        response: { 200: result, ...errors },
      },
    },
    async () =>
      mirror ? { configured: true, ...mirror.status() } : { configured: false },
  );

  r.post(
    "/api/sync/reconcile",
    {
      schema: {
        tags,
        summary: "Compare the whole mirror with Stalwart and report the drift",
        description: "Changes nothing. 503 when Stalwart cannot be reached.",
        body: z.object({}).nullish(),
        response: { 200: result, ...errors },
      },
    },
    async (_request, reply) => run(reply, (m) => m.reconcile()),
  );

  r.post(
    "/api/sync/repair",
    {
      schema: {
        tags,
        summary: "Repair the mirror so it equals Stalwart",
        description:
          "Adds missing contacts, rewrites mismatched ones and removes contacts Stalwart no longer has (audited). Removals above 20 % of the mirror (at least 10 rows), or against an empty Stalwart list, are held back and reported as `deletionsHeld`; `force=true` applies them. Write scope only.",
        querystring: z.object({ force: z.enum(["true", "false"]).optional() }),
        body: z.object({}).nullish(),
        response: { 200: result, ...errors },
      },
    },
    async (request, reply) =>
      run(reply, (m) => m.repair({ force: request.query.force === "true" })),
  );

  r.post(
    "/api/sync/book-migration",
    {
      schema: {
        tags,
        summary: "Move the contacts to the shared address book (one time)",
        description:
          "Copies the cards of the service account's own book to the shared book, rewires the mirror and merges duplicates (ADR-012). `dryRun` is true by default and only counts: nothing is written. `dryRun=false` runs it; a rerun after a complete run does nothing. Write scope only.",
        querystring: z.object({
          dryRun: z.enum(["true", "false"]).default("true"),
        }),
        body: z.object({}).nullish(),
        response: { 200: result, ...errors },
      },
    },
    async (request, reply) =>
      run(reply, (m) =>
        m.exclusive(() =>
          migrateToSharedBook({
            db,
            client: m.client,
            admin: stalwartAs(operatorActor()),
            dryRun: request.query.dryRun === "true",
          }),
        ),
      ),
  );
}
