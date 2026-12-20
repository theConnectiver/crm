import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import swagger from "@fastify/swagger";
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from "fastify-type-provider-zod";
import { z } from "zod";
import { FEED_TOKEN_PATTERN } from "./auth/feed-tokens.ts";
import { SESSION_COOKIE } from "./auth/session.ts";
import type { Config } from "./config.ts";
import type { Db } from "./db/open.ts";
import {
  REDACT_PATHS,
  createMaskingStream,
  type LogDestination,
} from "./logging.ts";
import { registerErrorHandler } from "./errors.ts";
import { setupAuth } from "./auth/routes.ts";
import { tokenRoutes } from "./auth/token-routes.ts";
import { oauthRoutes } from "./oauth/routes.ts";
import { oauthGrantRoutes } from "./oauth/grants.ts";
import { killSwitchRoutes } from "./oauth/killswitch.ts";
import {
  actorOf,
  registerSecurity,
  type RateLimitSettings,
} from "./security/index.ts";
import { createEgressFetch } from "./net/egress.ts";
import { registerOpenApi, trackRoutes, type RouteRecord } from "./openapi.ts";
import { adminRoutes } from "./admin/index.ts";
import type { DnsResolver } from "./net/dnsEgress.ts";
import type { ChatModel } from "./assistant/model.ts";
import { assistantTaskRoutes } from "./assistant/tasks.ts";
import { assistantReviewRoutes } from "./assistant/review.ts";
import { assistantConfigRoutes } from "./settings/assistant.ts";
import { settingsRoutes } from "./settings/index.ts";
import { systemAdminRoutes } from "./admin/system.ts";
import { vitalsRoutes } from "./vitals/routes.ts";
import { attachmentsRoutes } from "./attachments/routes.ts";
import { removePartialUploads } from "./attachments/files.ts";
import { recordsRoutes } from "./records/routes.ts";
import { createBookInit } from "./contacts/ensureBook.ts";
import { contactMergeRoutes } from "./contacts/mergeRoutes.ts";
import { calendarRoutes } from "./calendar/routes.ts";
import { freeBusyRoutes } from "./calendar/freebusy-routes.ts";
import { icsFeedRoutes } from "./calendar/icsFeed.ts";
import { bookingRoutes } from "./calendar/booking-routes.ts";
import { appointmentRoutes } from "./calendar/appointments-routes.ts";
import { intakeDetectRoutes } from "./intake/detectRoute.ts";
import { intakeOutcomeRoutes } from "./intake/outcomeRoute.ts";
import { intakePrefsRoutes } from "./intake/prefsRoute.ts";
import { intakeUndoRoutes } from "./intake/undoRoute.ts";
import { buildIntakeScheduler } from "./intake/wiring.ts";
import { buildEventIndexScheduler } from "./calendar/eventIndexWiring.ts";
import { buildMailFeed } from "./mail/feed/wiring.ts";
import type { FeedSubscribers } from "./mail/feed/feedSubscribers.ts";
import { metaRoutes } from "./meta/routes.ts";
import { folderRoutes } from "./mail/routes/folders.ts";
import { mailboxRoutes } from "./mail/routes/mailboxes.ts";
import { messageRoutes } from "./mail/routes/messages.ts";
import { submitRoutes, uploadRoutes } from "./mail/submit/routes.ts";
import { mailLinksRoutes } from "./mail/links/linksRoute.ts";
import { companyHubRoutes } from "./hub/companyHubRoute.ts";
import { timelineRoutes } from "./hub/timelineRoute.ts";
import { conversationsRoutes } from "./hub/conversationsRoute.ts";
import { readerRoutes } from "./mail/render/routes.ts";
import { invitationAnswerRoutes } from "./calendar/invitationAnswer.ts";
import { invitationRoutes } from "./mail/render/invitationRoute.ts";
import { peopleRoutes } from "./mail/people/peopleRoute.ts";
import { appPasswordRoutes } from "./phones/appPasswords.ts";
import { pushRoutes } from "./push/routes.ts";
import { createEventBus } from "./hub/eventBus.ts";
import { createNotificationStore } from "./push/notifications.ts";
import { notificationRoutes } from "./push/notificationRoutes.ts";
import { automationRoutes } from "./automations/routes.ts";
import { sequenceRoutes } from "./sequences/routes.ts";
import { buildAutomationScheduler } from "./automations/wiring.ts";
import type { Resolver as PinnedResolver } from "./push/pinnedAgent.ts";
import { createPushSender, type Transport } from "./push/sender.ts";
import { staticRoutes } from "./static.ts";
import { viewsRoutes } from "./records/views-routes.ts";
import { reportsRoutes } from "./reports/routes.ts";
import { quoteRoutes } from "./quotes/routes.ts";
import { objectRoutes } from "./meta/objectRoutes.ts";
import { messagingSearchRoutes } from "./mail/search/routes.ts";
import { initStalwartAdmin } from "./stalwart/admin/index.ts";
import type { PushScheduler } from "./push/scheduler.ts";
import { buildPushScheduler, subscribeMailPush } from "./push/wiring.ts";
import { createStalwartClient } from "./stalwart/client.ts";
import { registerContactWriteGate, syncRoutes } from "./stalwart/routes.ts";
import {
  createMirror,
  type Mirror,
  type MirrorOptions,
} from "./stalwart/sync.ts";
import { hubSendRoutes } from "./hub/sendRoute.ts";
import { eventsRoutes } from "./hub/eventsRoute.ts";
import { mcpRoutes } from "./mcp/routes.ts";
import { registerApprovalGate } from "./approvals/gate.ts";
import { auditFeedRoutes } from "./approvals/auditFeed.ts";
import { approvalRoutes } from "./approvals/routes.ts";
import { agentEventRoutes } from "./agentEvents/routes.ts";
import { subscribeAgentMailEvents } from "./agentEvents/mailEvents.ts";

/** Largest accepted request body; bigger ones get 413. */
export const BODY_LIMIT_BYTES = 1024 * 1024;

export type AppDeps = {
  config: Config;
  db: Db;
  /** Log sink; defaults to stdout. Tests pass a capturing sink. */
  logSink?: (line: string) => void;
  /** Clock in ms, replaceable in tests (session idle timeout). */
  now?: () => number;
  /** Rate limit overrides; tests lower them. */
  rateLimits?: Partial<RateLimitSettings>;
  /**
   * Contact mirror settings. Polling starts when the server is ready, only if
   * STALWART_SERVICE_TOKEN is set, and never in `test` unless `autoStart` says so.
   */
  /** Startup check of the Stalwart login endpoint; off in `test` unless set. */
  loginCanary?: boolean;
  /** Timeout of one Stalwart login check (default 10 s). */
  loginTimeoutMs?: number;
  /** Resolver of the administration DNS check (SV-Server); tests replace it. */
  dnsResolver?: DnsResolver;
  /** Web Push transport; tests replace it so no request leaves the process. */
  pushTransport?: Transport;
  /** SSE heartbeat period in ms (default 25 s); tests lower it. */
  eventsHeartbeatMs?: number;
  /** Model of the assistant tasks; tests replace it so no request leaves the process. */
  assistantModel?: ChatModel;
  /** Automation webhook transport and DNS answers; tests replace them so no request leaves the process. */
  automationTransport?: typeof fetch;
  automationResolver?: PinnedResolver;
  mirror?: Partial<
    Pick<MirrorOptions, "intervalMs" | "reconcileEveryMs" | "schedule">
  > & { autoStart?: boolean };
};

export async function buildApp({
  config,
  db,
  assistantModel,
  automationTransport,
  automationResolver,
  logSink,
  now = Date.now,
  rateLimits,
  mirror: mirrorOptions = {},
  loginCanary = config.nodeEnv !== "test",
  loginTimeoutMs,
  dnsResolver,
  pushTransport,
  eventsHeartbeatMs,
}: AppDeps) {
  // Startup only: this process is the single writer, so no upload is live yet.
  removePartialUploads(config.attachments.dir);
  const stream: LogDestination = createMaskingStream(
    config.secretValues,
    logSink,
    [
      ...(config.stalwartAdmin ? [config.stalwartAdmin.mask] : []),
      // The ICS feed token is in the URL, so it would reach the request log.
      (text: string) => text.replace(FEED_TOKEN_PATTERN, "[REDACTED]"),
    ],
  );
  const app = Fastify({
    // Trust `config.trustProxy` hops: the socket peer, then that many minus one
    // X-Forwarded-For entries from the right. Never `true`, so a forged left
    // part is ignored. A plain number would fail closed in this Fastify
    // (it trusts nothing), hence the function.
    trustProxy: (_address: string, hop: number) => hop < config.trustProxy,
    bodyLimit: BODY_LIMIT_BYTES,
    logger: {
      level: config.logLevel,
      redact: { paths: REDACT_PATHS, censor: "[REDACTED]" },
      stream,
      serializers: {
        // The callback URL carries the one-time code and state: log the path only.
        req: (req) => ({
          method: req.method,
          url: req.url?.split("?")[0],
          host: req.headers?.host,
        }),
      },
    },
  }).withTypeProvider<ZodTypeProvider>();

  const routes = trackRoutes(app);
  app.decorate("routeTable", routes);
  registerErrorHandler(app);

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(swagger, {
    openapi: {
      openapi: "3.1.0",
      info: {
        title: "CRM API",
        version: "0.1.0",
        description:
          "Also exposed as an MCP server at POST /mcp (Streamable HTTP, stateless, Bearer pass-through): one tool per operation, generated from this document. See docs/mcp.md.",
      },
      components: {
        securitySchemes: {
          bearerAuth: {
            type: "http",
            scheme: "bearer",
            description:
              "Sluice API token (crm_...). A read token may call GET routes only.",
          },
          cookieAuth: {
            type: "apiKey",
            in: "cookie",
            name: SESSION_COOKIE,
            description: "Login session; mutations must be same-origin.",
          },
        },
      },
      // Default for every route; public ones override with `security: []`.
      security: [{ bearerAuth: [] }, { cookieAuth: [] }],
    },
    transform: jsonSchemaTransform,
  });

  app.decorate(
    "egressFetch",
    createEgressFetch({ allowedHosts: config.egressAllowedHosts }),
  );

  registerSecurity(app, { config, db, now, rateLimits });
  // CAL-5: one bus for the SSE channel and the notification center.
  const eventBus = createEventBus(undefined, { warn: (m) => app.log.warn(m) });
  const notifications = createNotificationStore(db, now);
  const pushSender = createPushSender({
    db,
    config,
    now,
    onNotify: (userId, payload) => {
      notifications.record(userId, payload);
      eventBus.publish(userId, "event: notification.new\ndata: {}\n\n");
    },
    log: { info: (m) => app.log.info(m), warn: (m) => app.log.warn(m) },
    transport: pushTransport,
  });
  // Held actions of Bearer callers: after the guard (needs the principal), before any route.
  const approvals = registerApprovalGate(app, {
    db,
    now,
    limits: config.approvals,
    onChange: (userId) => {
      if (userId !== null) {
        eventBus.publish(userId, "event: approval.changed\ndata: {}\n\n");
      }
    },
    notify: (userId, summary, id, internal) =>
      void pushSender
        .sendToUser(userId, {
          title: internal ? "Invitation à valider" : "Validation requise",
          body: summary.slice(0, 140),
          url: "/approvals",
          tag: `approval-${id}`,
        })
        .catch((error: unknown) =>
          app.log.warn({ err: error }, "approval push failed"),
        ),
  });
  await setupAuth(app, {
    config,
    db,
    now,
    loginAttempts: rateLimits?.loginAttempts,
    loginCanary,
    loginTimeoutMs,
  });
  await app.register(oauthRoutes, { db, config, now });
  await app.register(oauthGrantRoutes, { db, now });
  await app.register(killSwitchRoutes, { db, now });
  await app.register(tokenRoutes, {
    db,
    actorOf,
    apiPublicUrl: config.apiPublicUrl ?? null,
  });

  const { autoStart = config.nodeEnv !== "test", ...mirrorRest } =
    mirrorOptions;
  // Administration client: one process-wide instance, its own allow-list
  // (the internal host only). Reached through `stalwartAs(actor)`.
  initStalwartAdmin(config.stalwartAdmin, {
    logger: { warn: (fields, message) => app.log.warn(fields, message) },
  });
  app.addHook("onClose", async () => initStalwartAdmin(undefined));
  const serviceClient = config.stalwartServiceToken
    ? createStalwartClient({
        config,
        fetchImpl: app.egressFetch,
        logger: { warn: (fields, message) => app.log.warn(fields, message) },
      })
    : null;
  const mirror = serviceClient
    ? createMirror({
        db,
        now,
        client: serviceClient,
        log: app.log,
        ...mirrorRest,
      })
    : null;
  // Prepares the shared address book when a contact write finds it missing.
  const initBook = serviceClient
    ? createBookInit(db, serviceClient)
    : undefined;
  app.decorate("mirror", mirror);
  if (mirror) {
    if (autoStart) app.addHook("onReady", async () => mirror.start());
    app.addHook("onClose", async () => mirror.stop());
  }
  registerContactWriteGate(app, mirror);

  app.get(
    "/healthz",
    {
      schema: {
        security: [],
        response: { 200: z.object({ status: z.literal("ok") }) },
      },
    },
    async () => {
      db.prepare("select 1").get();
      return { status: "ok" as const };
    },
  );

  const attachmentsDir = config.attachments.dir;
  await app.register(attachmentsRoutes, {
    db,
    actorOf,
    dir: attachmentsDir,
    maxBytes: config.attachments.maxBytes,
  });
  await app.register(recordsRoutes, {
    db,
    actorOf,
    attachmentsDir,
    initBook,
  });
  await app.register(contactMergeRoutes, { db, actorOf, initBook });
  await app.register(approvalRoutes, { db, gate: approvals });
  // Expiry is otherwise lazy (on the next read): sweep so open pages hear it.
  const expirySweep = setInterval(() => approvals.store.expireDue(), 30_000);
  expirySweep.unref();
  app.addHook("onClose", async () => clearInterval(expirySweep));
  await app.register(auditFeedRoutes, { db });
  // AI-1: the agent events feed behind the MCP tool wait_for_events.
  await app.register(agentEventRoutes, { db });
  await app.register(viewsRoutes, { db });
  await app.register(reportsRoutes, { db });
  await app.register(quoteRoutes, { db, actorOf, now });
  await app.register(metaRoutes, { db, actorOf });
  await app.register(objectRoutes, { db, actorOf });
  await app.register(syncRoutes, { mirror });
  await app.register(mailboxRoutes, { db });
  await app.register(folderRoutes);
  await app.register(messageRoutes, { db });
  await app.register(submitRoutes, { db, limits: config.mail });
  await app.register(uploadRoutes, { limits: config.mail });
  await app.register(readerRoutes, { db });
  await app.register(invitationRoutes, {
    authservId: new URL(config.stalwartUrl).hostname,
  });
  await app.register(invitationAnswerRoutes, {
    db,
    authservId: new URL(config.stalwartUrl).hostname,
  });
  await app.register(peopleRoutes, { db });
  await app.register(appPasswordRoutes, { db });
  await app.register(adminRoutes, {
    db,
    actorOf,
    superAdminEmail: config.login.superAdminEmail,
    dnsResolver,
  });
  await app.register(settingsRoutes, { db, actorOf });
  await app.register(assistantConfigRoutes, {
    db,
    actorOf,
    secret: config.sessionSecret,
  });
  await app.register(assistantTaskRoutes, {
    db,
    config,
    now,
    model: assistantModel,
  });
  await app.register(assistantReviewRoutes, { db, now });
  await app.register(pushRoutes, { db, config, now, sender: pushSender });
  await app.register(notificationRoutes, { db, store: notifications });
  await app.register(automationRoutes, {
    db,
    secret: config.sessionSecret,
    allowedHosts: config.automationWebhookHosts,
    now,
  });
  await app.register(sequenceRoutes, { db, now });
  // The server entry starts it (tests drive it by hand).
  const automationScheduler = buildAutomationScheduler({
    db,
    config,
    now,
    log: { warn: (m) => app.log.warn(m) },
    transport: automationTransport,
    resolver: automationResolver,
  });
  app.decorate("automationScheduler", automationScheduler);
  app.addHook("onClose", async () => automationScheduler.stop());
  // The server entry starts it (tests drive it by hand).
  const pushScheduler = buildPushScheduler({
    db,
    sender: pushSender,
    now,
    log: { warn: (m) => app.log.warn(m) },
  });
  app.decorate("pushScheduler", pushScheduler);
  app.addHook("onClose", async () => pushScheduler.stop());
  const eventIndexScheduler = buildEventIndexScheduler({
    db,
    now,
    log: { warn: (m) => app.log.warn(m) },
  });
  app.decorate("eventIndexScheduler", eventIndexScheduler);
  app.addHook("onClose", async () => eventIndexScheduler.stop());
  // HUB-3: one feed worker per user; consumers register on mailFeedSubscribers.
  const mailFeed = buildMailFeed({
    db,
    now,
    log: { warn: (m) => app.log.warn(m) },
  });
  app.decorate("mailFeed", mailFeed.scheduler);
  app.decorate("mailFeedSubscribers", mailFeed.subscribers);
  // HUB-10: the mail push is a feed subscriber (no JMAP polling of its own).
  subscribeMailPush({
    db,
    sender: pushSender,
    subscribers: mailFeed.subscribers,
  });
  // AI-1: new mail also feeds the agent events (wait_for_events).
  subscribeAgentMailEvents({ db, subscribers: mailFeed.subscribers });
  app.addHook("onClose", async () => mailFeed.scheduler.stop());
  // HUB-11: invitation intake is a consumer of the shared mail feed (INT-3):
  // no cursor and no JMAP query of its own.
  const intakeScheduler = buildIntakeScheduler({
    db,
    authservId: new URL(config.stalwartUrl).hostname,
    now,
    log: { warn: (m) => app.log.warn(m) },
    feed: {
      subscribers: mailFeed.subscribers,
      tick: () => mailFeed.scheduler.tick(),
      resetBackoff: mailFeed.resetBackoff,
    },
  });
  app.decorate("intakeScheduler", intakeScheduler);
  app.addHook("onClose", async () => intakeScheduler.stop());
  await app.register(systemAdminRoutes, { db, actorOf });
  await app.register(vitalsRoutes, { db, now });
  await app.register(calendarRoutes, { db });
  await app.register(freeBusyRoutes);
  await app.register(icsFeedRoutes, { db });
  await app.register(appointmentRoutes, { db });
  await app.register(bookingRoutes, { db, now });
  await app.register(messagingSearchRoutes);
  await app.register(intakeDetectRoutes, { now, db });
  await app.register(intakeOutcomeRoutes, { db });
  await app.register(intakePrefsRoutes, { db });
  await app.register(intakeUndoRoutes, { db });
  await app.register(mailLinksRoutes, { db });
  await app.register(timelineRoutes, { db, secret: config.sessionSecret });
  await app.register(companyHubRoutes, { db, secret: config.sessionSecret });
  await app.register(conversationsRoutes, { db, secret: config.sessionSecret });
  await app.register(hubSendRoutes, { db, limits: config.mail, now });
  // HUB-13: per-user SSE channel, fed by the mail feed (ids only).
  await app.register(eventsRoutes, {
    db,
    subscribers: mailFeed.subscribers,
    heartbeatMs: eventsHeartbeatMs,
    bus: eventBus,
  });
  // MCP-3: the whole API as MCP tools, over the routes above (adr/ADR-020-mcp-server-from-openapi.md).
  await app.register(mcpRoutes, { publicUrl: config.apiPublicUrl, now });
  registerOpenApi(app);
  if (config.staticDir)
    await app.register(staticRoutes, { root: config.staticDir });

  return app;
}

declare module "fastify" {
  interface FastifyInstance {
    egressFetch: typeof fetch;
    /** The contact mirror; null when STALWART_SERVICE_TOKEN is not set. */
    mirror: Mirror | null;
    /** The Web Push scheduler; null when push is not configured. */
    pushScheduler: PushScheduler;
    /** The intake scheduler (INT-3); started by the server entry. */
    intakeScheduler: PushScheduler;
    /** Automation rules and signed webhooks (CRM-2); started by the server entry. */
    automationScheduler: PushScheduler;
    eventIndexScheduler: PushScheduler;
    /** The mail feed worker (HUB-3); started by the server entry. */
    mailFeed: PushScheduler;
    /** Registry of the feed's consumers (HUB-3). */
    mailFeedSubscribers: FeedSubscribers;
    /** Every registered route, for the OpenAPI contract test. */
    routeTable: RouteRecord[];
    /** Present only when STATIC_DIR is set: sends the front's index.html. */
    serveSpa: (request: FastifyRequest, reply: FastifyReply) => FastifyReply;
  }
}
