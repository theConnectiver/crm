// Web Push sender (PUSH-3, PRD 14, ADR-017). One module owns every send:
//  - the endpoint guard runs before EVERY send on the stored endpoint; a row
//    that fails it is deleted and the network is never touched;
//  - web-push's own https.request is used (no redirect following), with a 10 s
//    timeout and never a proxy, through an agent that resolves the host,
//    refuses any non-public address and connects to the checked one;
//  - at most 4 sends in flight (small in-module limiter), and at most 60 sends
//    per user per hour. The hourly cap is an in-memory fixed window: one
//    process, so a restart resets it (acceptable, it is an abuse brake only);
//  - 404/410 delete the subscription, 5 consecutive other failures delete it;
//  - logs carry the push host and status only: never the full endpoint, keys
//    or payload text.
// When push is not configured the sender is a no-op returning {sent: 0}.

import { createRequire } from "node:module";
import type webpushTypes from "web-push";
import type { PushSubscription, RequestOptions } from "web-push";
import type { Config } from "../config.ts";
import type { Db } from "../db/open.ts";
import { createRateLimiter } from "../security/rate-limit.ts";
import { isAllowedPushEndpoint } from "./endpointGuard.ts";
import { createPinnedAgent, type Resolver } from "./pinnedAgent.ts";

// web-push is CommonJS and exports a class instance, which ESM named imports
// cannot see; load it through require.
export const webpush = createRequire(import.meta.url)(
  "web-push",
) as typeof webpushTypes;

export const MAX_PAYLOAD_BYTES = 1024;
export const SEND_TIMEOUT_MS = 10_000;
export const MAX_FAILURES = 5;
const CONCURRENCY = 4;
const PER_USER_PER_HOUR = 60;
const HOUR_MS = 3_600_000;
const DEFAULT_TTL_SECONDS = 3600;
const MAX_TOPIC_LENGTH = 32;

export type PushPayload = {
  title: string;
  body: string;
  url: string;
  tag: string;
};
export type SendOptions = {
  /** Seconds the push service may hold the message (default 3600). */
  ttl?: number;
  urgency?: "normal" | "high";
  /** Collapse key; sanitized to the RFC 8030 topic alphabet, 32 chars max. */
  topic?: string;
};
export type SubscriptionRow = {
  id: string;
  user_id: number;
  endpoint: string;
  p256dh: string;
  auth: string;
};
export type SendOutcome = "sent" | "failed" | "dropped" | "limited";
export type SendSummary = { sent: number; failed: number };
export type Transport = (
  subscription: PushSubscription,
  body: string,
  options: RequestOptions,
) => Promise<{ statusCode: number }>;
export type SenderLog = {
  info: (msg: string) => void;
  warn: (msg: string) => void;
};

export type PushSender = {
  sendToUser: (
    userId: number,
    payload: PushPayload,
    opts?: SendOptions,
  ) => Promise<SendSummary>;
  sendToSubscription: (
    row: SubscriptionRow,
    payload: PushPayload,
    opts?: SendOptions,
  ) => Promise<SendOutcome>;
};

/** Keep only the RFC 8030 topic alphabet (base64url), at most 32 chars. */
export function sanitizeTopic(topic: string | undefined): string | undefined {
  const clean = (topic ?? "")
    .replace(/[^A-Za-z0-9_-]/g, "")
    .slice(0, MAX_TOPIC_LENGTH);
  return clean === "" ? undefined : clean;
}

/** JSON of exactly the 4 payload fields; throws when it exceeds 1024 bytes. */
export function encodePayload(payload: PushPayload): string {
  const { title, body, url, tag } = payload;
  const text = JSON.stringify({ title, body, url, tag });
  if (Buffer.byteLength(text) > MAX_PAYLOAD_BYTES) {
    throw new RangeError(`Push payload exceeds ${MAX_PAYLOAD_BYTES} bytes.`);
  }
  return text;
}

const hostOf = (endpoint: string): string => {
  try {
    return new URL(endpoint).hostname;
  } catch {
    return "invalid";
  }
};

export function createPushSender(deps: {
  db: Db;
  config: Config;
  now: () => number;
  log?: SenderLog;
  /** Replaceable in tests; defaults to web-push's own HTTPS request. */
  transport?: Transport;
  /** DNS resolver for the connect-time address pin; tests inject one. */
  resolver?: Resolver;
  /** Called once per notification, before the Web Push fan-out (CAL-5). */
  onNotify?: (userId: number, payload: PushPayload) => void;
}): PushSender {
  const { db, config, now } = deps;
  const log = deps.log ?? { info: () => {}, warn: () => {} };
  // One agent for all sends: every socket connects to a checked public address.
  const agent = createPinnedAgent(deps.resolver);
  const transport: Transport =
    deps.transport ??
    ((sub, body, options) => webpush.sendNotification(sub, body, options));
  const hourly = createRateLimiter({
    max: PER_USER_PER_HOUR,
    windowMs: HOUR_MS,
    now,
  });

  let active = 0;
  const waiting: (() => void)[] = [];
  const acquire = async () => {
    if (active >= CONCURRENCY) {
      await new Promise<void>((resolve) => waiting.push(resolve));
    } else {
      active += 1;
    }
  };
  const release = () => {
    const next = waiting.shift();
    if (next) next();
    else active -= 1;
  };

  const remove = (id: string) =>
    db.prepare("delete from push_subscriptions where id = ?").run(id);

  async function sendToSubscription(
    row: SubscriptionRow,
    payload: PushPayload,
    opts: SendOptions = {},
  ): Promise<SendOutcome> {
    const push = config.push;
    const body = encodePayload(payload);
    const host = hostOf(row.endpoint);
    if (!isAllowedPushEndpoint(row.endpoint)) {
      remove(row.id);
      log.warn(
        `push: subscription ${row.id} removed, host not allowed (${host})`,
      );
      return "dropped";
    }
    if (!hourly.hit(String(row.user_id)).allowed) {
      log.warn(`push: hourly cap reached for user ${row.user_id}`);
      return "limited";
    }
    const options: RequestOptions = {
      vapidDetails: {
        subject: push.subject,
        publicKey: push.publicKey,
        privateKey: push.privateKey,
      },
      TTL: opts.ttl ?? DEFAULT_TTL_SECONDS,
      urgency: opts.urgency ?? "normal",
      timeout: SEND_TIMEOUT_MS,
      agent,
    };
    const topic = sanitizeTopic(opts.topic);
    if (topic) options.topic = topic;

    await acquire();
    try {
      await transport(
        {
          endpoint: row.endpoint,
          keys: { p256dh: row.p256dh, auth: row.auth },
        },
        body,
        options,
      );
      db.prepare(
        "update push_subscriptions set last_success_at = ?, failure_count = 0 where id = ?",
      ).run(new Date(now()).toISOString(), row.id);
      return "sent";
    } catch (error) {
      const status = (error as { statusCode?: unknown }).statusCode;
      if (status === 404 || status === 410) {
        remove(row.id);
        log.info(`push: subscription ${row.id} gone (${host}, ${status})`);
        return "failed";
      }
      db.prepare(
        "update push_subscriptions set failure_count = failure_count + 1 where id = ?",
      ).run(row.id);
      const count = db
        .prepare("select failure_count from push_subscriptions where id = ?")
        .get(row.id) as { failure_count: number } | undefined;
      const reason = typeof status === "number" ? String(status) : "network";
      if (count && count.failure_count >= MAX_FAILURES) {
        remove(row.id);
        log.warn(
          `push: subscription ${row.id} removed after ${MAX_FAILURES} failures (${host}, ${reason})`,
        );
      } else {
        log.warn(`push: send failed (${host}, ${reason})`);
      }
      return "failed";
    } finally {
      release();
    }
  }

  async function sendToUser(
    userId: number,
    payload: PushPayload,
    opts?: SendOptions,
  ): Promise<SendSummary> {
    encodePayload(payload); // reject an oversize payload before touching rows
    try {
      deps.onNotify?.(userId, payload);
    } catch (error) {
      log.warn(`push: notification center record failed (${String(error)})`);
    }
    const rows = db
      .prepare(
        `select s.id, s.user_id, s.endpoint, s.p256dh, s.auth
         from push_subscriptions s join users u on u.id = s.user_id
         where s.user_id = ? and u.disabled_at is null
         order by s.created_at, s.id`,
      )
      .all(userId) as SubscriptionRow[];
    const outcomes = await Promise.all(
      rows.map((row) => sendToSubscription(row, payload, opts)),
    );
    return {
      sent: outcomes.filter((o) => o === "sent").length,
      failed: outcomes.filter((o) => o === "failed").length,
    };
  }

  return { sendToUser, sendToSubscription };
}
