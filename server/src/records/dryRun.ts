import type { FastifyRequest } from "fastify";
import type { Db } from "../db/open.ts";

/**
 * Dry-run contract between the MCP bridge and the generic records routes
 * (/api/:entity). A write tool called with `dryRun: true` sets this header;
 * the route then runs the same validation and permission checks and answers
 * the preview of the change (before/after) without committing anything: no
 * row, no audit entry, no approval request, no mail, no file release.
 */
export const DRY_RUN_HEADER = "x-crm-dry-run";

/** Route patterns that honor the header: only the generic records routes. */
export const DRY_RUN_ROUTES = /^\/api\/:entity(\/:id)?$/;

/** True when the request asks for a dry run. */
export function wantsDryRun(request: FastifyRequest): boolean {
  return request.headers[DRY_RUN_HEADER] === "1";
}

/** Carries the preview out of a transaction that is rolled back on purpose. */
class DryRunRollback extends Error {
  readonly preview: unknown;
  constructor(preview: unknown) {
    super("dry run: rolled back on purpose");
    this.name = "DryRunRollback";
    this.preview = preview;
  }
}

/**
 * Run `write` inside a transaction that always rolls back: every validation
 * and constraint check of the real write runs, and nothing is committed (the
 * audit rows the write may produce go away with it). Returns what `write`
 * produced — the preview. An error thrown by `write` itself propagates
 * unchanged, so validation and permission failures surface as on a real write.
 * The callback must stay synchronous: better-sqlite3 transactions cannot
 * span an await.
 */
export function dryRun<T>(db: Db, write: () => T): T {
  const run = db.transaction((): never => {
    throw new DryRunRollback(write());
  });
  try {
    run();
  } catch (error) {
    if (error instanceof DryRunRollback) return error.preview as T;
    throw error;
  }
  throw new Error("dry run: the transaction committed instead of rolling back");
}
