// Public surface of the Stalwart administration client. The raw key is not
// reachable from here: the only way to call Stalwart is `stalwartAs(actor)`
// with an Actor produced by the authorization guard (auth/actor.ts, replaced
// by the A3 guard). The function that unboxes the key stays in ./key.ts and is not exported.

import { isMintedActor, type Actor } from "../../auth/actor.ts";
import type { JmapLogger } from "../client.ts";
import {
  createAdminTransport,
  type AdminSettings,
  type AdminTransport,
} from "./client.ts";
import { StalwartAdminNotConfiguredError } from "./errors.ts";

export type {
  AdminPatch,
  AdminSettings,
  AdminTransport,
  DavRequest,
  DavResponse,
} from "./client.ts";
export { STALWART_CAPABILITY } from "./client.ts";
export * from "./errors.ts";
export type * from "./generated/types.ts";
export { ADMIN_OBJECT_NAMES } from "./generated/types.ts";

/** What `stalwartAs` returns: the typed calls, bound to one authorized actor. */
export type StalwartAdminClient = Readonly<AdminTransport>;

let transport: AdminTransport | undefined;
// Bounded clients keep their JMAP session per instance, so one is reused per
// policy until `initStalwartAdmin` replaces the configuration. Policies must be
// a fixed set of constants: the map is unbounded otherwise.
let bounded = new Map<string, StalwartAdminClient>();
let rebuild:
  | ((policy: { timeoutMs?: number; maxRetries?: number }) => AdminTransport)
  | undefined;

/** A bounded call policy for a caller that must not wait on a slow account. */
export type StalwartCallPolicy = { timeoutMs?: number; maxRetries?: number };

/**
 * Configure the client once at startup from `config.stalwartAdmin` (the key
 * stays boxed). Calling it again replaces the previous client. Without
 * settings, `stalwartAs` throws StalwartAdminNotConfiguredError.
 */
export function initStalwartAdmin(
  settings: AdminSettings | undefined,
  deps: { fetchImpl?: typeof fetch; logger?: JmapLogger } = {},
): void {
  const build = (policy: StalwartCallPolicy = {}) =>
    createAdminTransport({
      settings: settings!,
      fetchImpl: deps.fetchImpl,
      logger: deps.logger,
      ...policy,
    });
  bounded = new Map();
  transport = settings ? build() : undefined;
  rebuild = settings ? build : undefined;
}

/** A client for an Actor the guard already authorized. */
export function stalwartAs(
  actor: Actor,
  policy?: StalwartCallPolicy,
): StalwartAdminClient {
  if (!isMintedActor(actor)) {
    throw new TypeError(
      "stalwartAs needs an Actor produced by the authorization guard",
    );
  }
  if (!transport) throw new StalwartAdminNotConfiguredError();
  if (policy && rebuild) {
    const key = `${policy.timeoutMs ?? ""}/${policy.maxRetries ?? ""}`;
    let client = bounded.get(key);
    if (!client) {
      client = Object.freeze({ ...rebuild(policy) });
      bounded.set(key, client);
    }
    return client;
  }
  return Object.freeze({ ...transport });
}
