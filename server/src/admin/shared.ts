import type { FastifyRequest } from "fastify";
import { HttpError } from "../errors.ts";
import {
  stalwartAs,
  toAdminErrorEnvelope,
  type StalwartAdminClient,
} from "../stalwart/admin/index.ts";

/** The administration client of the super-admin the guard let in. */
export function adminClient(request: FastifyRequest): StalwartAdminClient {
  // The routes of this module all use the "super-admin" policy, so the guard
  // always minted an Actor before the handler runs.
  return stalwartAs(request.actor!);
}

/**
 * Run a Stalwart call; a failure leaves as an HttpError with the status and
 * the safe message of the admin error envelope (never headers, bodies, keys).
 */
export async function viaStalwart<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof HttpError) throw error;
    const { httpStatus, message } = toAdminErrorEnvelope(error).error;
    throw new HttpError(httpStatus, message);
  }
}

export const notFound = (what: string): HttpError =>
  new HttpError(404, `${what} not found.`);
