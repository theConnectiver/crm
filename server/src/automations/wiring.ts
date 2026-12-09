import type { Config } from "../config.ts";
import type { Db } from "../db/open.ts";
import { createEgressFetch } from "../net/egress.ts";
import type { Resolver } from "../push/pinnedAgent.ts";
import { createPushScheduler, type PushScheduler } from "../push/scheduler.ts";
import { runSequences } from "../sequences/engine.ts";
import { tick } from "./engine.ts";
import { createPinnedFetch } from "./pinnedFetch.ts";

export type AutomationSchedulerDeps = {
  db: Db;
  config: Config;
  now?: () => number;
  log?: { warn: (msg: string) => void };
  /** Tests replace the DNS answers or the whole transport. */
  resolver?: Resolver;
  transport?: typeof fetch;
};

/**
 * The webhook sender: the egress guard (allowlist checked before any
 * connection, no redirect followed) over a fetch pinned to public addresses.
 */
export function buildAutomationScheduler(
  deps: AutomationSchedulerDeps,
): PushScheduler {
  const { db, config, now = Date.now, log } = deps;
  const fetchImpl = createEgressFetch({
    allowedHosts: config.automationWebhookHosts,
    fetchImpl: deps.transport ?? createPinnedFetch(deps.resolver),
    maxRedirects: 0,
  });
  return createPushScheduler({
    now,
    log,
    triggers: [
      {
        name: "automations",
        intervalMs: 15_000,
        run: () => tick({ db, secret: config.sessionSecret, fetchImpl, now }),
      },
      {
        name: "sequences",
        intervalMs: 60_000,
        run: async () => runSequences(db, now()),
      },
    ],
  });
}
