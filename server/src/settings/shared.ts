// Pieces the settings routes share (SV-Settings). The routes of this module
// use the "own-account" policy (the guard keeps a user on their own account)
// or the "session" policy (the signed-in user's own sessions); Stalwart is
// reached only through `stalwartAs(actor)`.

import type { FastifyRequest } from "fastify";
import { z } from "zod";
import { writeAudit } from "../audit.ts";
import type { Db } from "../db/open.ts";
import { HttpError } from "../errors.ts";
import {
  JmapSetError,
  stalwartAs,
  type StalwartAdminClient,
} from "../stalwart/admin/index.ts";
import { parseSetFailures } from "../stalwart/client.ts";

export { adminErrors as settingsErrors } from "../admin/domains.ts";
export { viaStalwart } from "../admin/shared.ts";
export { accountIdSchema } from "../mail/routes/mailboxes.ts";

/** An object id of Stalwart or of the CRM: letters, digits, dash, underscore. */
export const idSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid id");

export type SettingsDeps = {
  db: Db;
  actorOf: (request: FastifyRequest) => string | null;
};

/** The administration client of the user the guard let in. */
export function clientOf(request: FastifyRequest): StalwartAdminClient {
  if (!request.actor) throw new HttpError(403, "This route needs a session.");
  return stalwartAs(request.actor);
}

/**
 * Throw when a JMAP `/set` answer holds a failure. A missing object is a 404;
 * any other failure leaves as a `JmapSetError` (422 with the failure types).
 */
export function assertSet(answer: Record<string, unknown>): void {
  const failures = [
    ...Object.values(parseSetFailures(answer.notCreated)),
    ...Object.values(parseSetFailures(answer.notUpdated)),
    ...Object.values(parseSetFailures(answer.notDestroyed)),
  ];
  if (failures.length === 0) return;
  if (failures.every((f) => f.kind === "not_found")) {
    throw new HttpError(404, "Not found.");
  }
  throw new JmapSetError(failures);
}

/**
 * Audit entry written BEFORE a destructive call: if it cannot be written the
 * call is not made. Only names and ids go in, never a script body, a
 * signature or any secret.
 */
export function auditFirst(
  { db, actorOf }: SettingsDeps,
  request: FastifyRequest,
  entry: {
    action: "create" | "update" | "delete";
    entity: string;
    before?: unknown;
    after?: unknown;
  },
): void {
  writeAudit(db, { actor: actorOf(request), recordId: 0, ...entry });
}
