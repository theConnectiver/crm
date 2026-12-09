import type { FastifyInstance, RouteOptions } from "fastify";
import { isAllowlisted } from "./allowlist.ts";
import type { ActorRole } from "./actor.ts";

/**
 * Named access policies. Every route that is not on the allowlist declares one
 * with `config: { policy: "<name>" }` (or inherits it from `applyPolicy`).
 * The guard is the only code that evaluates them.
 */
export type Policy = {
  /** A UI session cookie is accepted. */
  session: boolean;
  /** A Sluice API token is accepted (a read token may only GET). */
  token: boolean;
  /**
   * An OAuth access token is accepted: it acts as its user, limited by the
   * scopes of the grant (oauth/scopes.ts maps each route to a scope).
   */
  oauth?: boolean;
  /** Role the session user must hold. */
  role?: ActorRole;
  /**
   * Name of the URL parameter that holds a Stalwart account id. A user may
   * only name their own account; the super-admin may name any.
   */
  accountParam?: string;
  /**
   * No session and no Sluice token: the secret in the URL (`:token`) is the
   * credential. The guard looks it up and answers 404 for a wrong or revoked one.
   */
  feedToken?: boolean;
  /** Same, for the public booking link (CAL-2): the `:token` names a live link. */
  bookingToken?: boolean;
  /** No HTTP route may use it: it is for command-line tools. */
  noRoute?: boolean;
};

export const POLICIES = {
  /** UI session only: login state, logout, token management. */
  session: { session: true, token: false },
  /** The CRM API: a session or a Sluice token (A2). */
  "session-or-token": { session: true, token: true, oauth: true },
  /**
   * Routes of the caller's own data with no `:accountId` (mail, calendar, hub):
   * a session, or an OAuth token whose scope covers the route. No API key: it has no user.
   */
  "session-or-oauth": { session: true, token: false, oauth: true },
  /** Administration: a session of the super-admin. */
  "super-admin": {
    session: true,
    token: false,
    oauth: true,
    role: "super-admin",
  },
  /**
   * Administration of API keys (/auth/tokens): the super-admin's browser
   * session only. An OAuth token, even with admin scopes, cannot mint keys.
   */
  "super-admin-session": {
    session: true,
    token: false,
    role: "super-admin",
  },
  /**
   * Per-account data (calendar, mail): a session, and `:accountId` must be the
   * user's own account unless the user is the super-admin.
   */
  "own-account": {
    session: true,
    token: false,
    oauth: true,
    accountParam: "accountId",
  },
  /**
   * The public, read-only ICS feed (CA6): the secret token in the URL is the
   * only credential. Not on the allowlist: the guard checks the token itself.
   */
  "ics-feed-token": { session: false, token: false, feedToken: true },
  /** The public booking link (CAL-2): the secret token in the URL is the only credential. */
  "booking-token": { session: false, token: false, bookingToken: true },
  /** Operator commands (book-cli): an Actor with no request, no HTTP route. */
  operator: {
    session: false,
    token: false,
    role: "super-admin",
    noRoute: true,
  },
  /** The Web Push scheduler (push/): reads mail as the user it polls; no request, no HTTP route. */
  "push-poller": {
    session: false,
    token: false,
    role: "user",
    noRoute: true,
  },
  /** The invitation scanner (intake/): reads mail and writes the calendar as the user it scans; no request, no HTTP route. */
  "intake-scanner": {
    session: false,
    token: false,
    role: "user",
    noRoute: true,
  },
  /** The mail feed worker (mail/index/): writes the private mail index; no request, no HTTP route. */
  "mail-indexer": {
    session: false,
    token: false,
    role: "user",
    noRoute: true,
  },
  /** The calendar feed worker (calendar/): writes the private event index; no request, no HTTP route. */
  "calendar-indexer": {
    session: false,
    token: false,
    role: "user",
    noRoute: true,
  },
} as const satisfies Record<string, Policy>;

export type PolicyName = keyof typeof POLICIES;

export const isPolicyName = (value: unknown): value is PolicyName =>
  typeof value === "string" && Object.hasOwn(POLICIES, value);

declare module "fastify" {
  interface FastifyContextConfig {
    /** Access policy of the route (auth/policy.ts). */
    policy?: PolicyName;
  }
}

/**
 * Give every route registered afterwards in this plugin scope the policy,
 * unless the route declares its own. Call it first in the plugin.
 */
export function applyPolicy(app: FastifyInstance, policy: PolicyName): void {
  app.addHook("onRoute", (route) => {
    route.config ??= {};
    route.config.policy ??= policy;
  });
}

const AUTO_METHODS = new Set(["HEAD", "OPTIONS"]);

/**
 * Registry rule: every route is on the allowlist or declares a known policy,
 * and no route uses a policy reserved to command-line tools. One line per
 * violation. Used by test/route-registry.test.ts.
 */
export function findPolicyViolations(
  routes: readonly {
    method: string;
    url: string;
    config: RouteOptions["config"];
  }[],
): string[] {
  const violations: string[] = [];
  for (const { method, url, config } of routes) {
    if (AUTO_METHODS.has(method)) continue;
    const label = `${method} ${url}`;
    if (isAllowlisted(method, url, config)) continue;
    const policy = config?.policy;
    if (policy === undefined) {
      violations.push(`${label}: no policy and not on the allowlist`);
    } else if (!isPolicyName(policy)) {
      violations.push(`${label}: unknown policy "${String(policy)}"`);
    } else if ("noRoute" in POLICIES[policy]) {
      violations.push(`${label}: policy "${policy}" cannot be used by a route`);
    }
  }
  return violations;
}
