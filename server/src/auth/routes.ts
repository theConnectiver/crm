// eslint-disable-next-line @typescript-eslint/no-unused-vars -- used by the module augmentation below
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  LoginRejectedError,
  ProviderUnavailableError,
  createOidcClient,
  safeEqual,
} from "./oidc.ts";
import {
  FLOW_COOKIE,
  SESSION_COOKIE,
  clearCookie,
  createSessionStore,
  readCookie,
  type SessionStore,
  setCookie,
} from "./session.ts";
import { registerLogin } from "./login.ts";
import type { Config } from "../config.ts";
import type { Db } from "../db/open.ts";

const errorBody = z.object({ error: z.string(), message: z.string() });
const emptyBody = z.object({}).passthrough().nullish();

export type AuthDeps = {
  config: Config;
  db: Db;
  now: () => number;
  loginAttempts?: number;
  loginCanary?: boolean;
  loginTimeoutMs?: number;
};

declare module "fastify" {
  interface FastifyRequest {
    /** Set by `app.authenticate`; the logged-in owner. */
    session?: { subject: string; email: string };
  }
  interface FastifyInstance {
    /** preHandler: 401 unless the request carries a live UI session. */
    authenticate(request: FastifyRequest, reply: FastifyReply): Promise<void>;
    /** UI session store, also read by the route guard. */
    sessions: SessionStore;
  }
}

/** Call directly (not via register) so `app.authenticate` is visible app-wide. */
export async function setupAuth(app: FastifyInstance, deps: AuthDeps) {
  const { config } = deps;
  const oidc = createOidcClient(config.oidc, app.egressFetch);
  const store = createSessionStore({
    db: deps.db,
    secret: config.sessionSecret,
    idleMs: config.sessionIdleMs,
    maxMs: config.sessionMaxMs,
    now: deps.now,
  });
  const typed = app.withTypeProvider<ZodTypeProvider>();

  const noStore = (reply: FastifyReply) =>
    reply.header("cache-control", "no-store");

  app.decorate("sessions", store);
  await registerLogin(app, {
    config,
    db: deps.db,
    now: deps.now,
    sessions: store,
    maxAttempts: deps.loginAttempts,
    canary: deps.loginCanary,
    timeoutMs: deps.loginTimeoutMs,
  });
  app.decorateRequest("session", undefined);
  app.decorate("authenticate", async (request, reply) => {
    const session = store.touch(
      readCookie(request.headers.cookie, SESSION_COOKIE),
    );
    if (!session) {
      await reply
        .code(401)
        .send({ error: "unauthenticated", message: "Log in first." });
      return;
    }
    request.session = session;
  });

  function fail(reply: FastifyReply, error: unknown, clearFlow = true) {
    noStore(reply);
    if (clearFlow) reply.header("set-cookie", clearCookie(FLOW_COOKIE, "Lax"));
    if (error instanceof ProviderUnavailableError) {
      return reply.code(503).send({
        error: "identity_provider_unavailable",
        message: "The Stalwart login service is unavailable. Try again later.",
      });
    }
    if (error instanceof LoginRejectedError) {
      return reply
        .code(error.status)
        .send({ error: "login_rejected", message: error.message });
    }
    throw error;
  }

  typed.get(
    "/auth/login",
    { schema: { security: [], response: { 503: errorBody } } },
    async (_req, reply) => {
      try {
        const flow = await oidc.begin();
        store.saveFlow(flow.state, flow.nonce, flow.codeVerifier);
        return noStore(reply)
          .header(
            "set-cookie",
            setCookie(FLOW_COOKIE, flow.state, "Lax", store.flowTtlSeconds),
          )
          .redirect(flow.url, 302);
      } catch (error) {
        return fail(reply, error, false);
      }
    },
  );

  typed.get(
    "/auth/callback",
    {
      schema: {
        security: [],
        response: { 400: errorBody, 401: errorBody, 503: errorBody },
        querystring: z.object({
          code: z.string().min(1).max(2048).optional(),
          state: z.string().min(1).max(256).optional(),
          error: z.string().max(256).optional(),
        }),
      },
    },
    async (request, reply) => {
      const { code, state, error } = request.query;
      const bound = readCookie(request.headers.cookie, FLOW_COOKIE);
      // The state must match both the browser that started the login and a
      // stored flow; the flow is consumed even when the checks fail.
      const flow = state ? store.takeFlow(state) : undefined;
      if (
        error ||
        !code ||
        !state ||
        !flow ||
        !bound ||
        !safeEqual(bound, state)
      ) {
        return fail(
          reply,
          new LoginRejectedError("login attempt invalid or expired", 400),
        );
      }
      try {
        const identity = await oidc.complete({
          code,
          codeVerifier: flow.codeVerifier,
          nonce: flow.nonce,
        });
        const token = store.create(identity);
        return noStore(reply)
          .header("set-cookie", [
            setCookie(SESSION_COOKIE, token, "Strict", store.idleSeconds),
            clearCookie(FLOW_COOKIE, "Lax"),
          ])
          .redirect("/", 302);
      } catch (failure) {
        if (failure instanceof LoginRejectedError && failure.refused) {
          // Operator procedure: the sub of the first refused login sets OIDC_ADMIN_SUB.
          app.log.info(
            { sub: failure.refused.subject, reason: failure.refused.reason },
            "login refused: identity is not the configured admin",
          );
        }
        return fail(reply, failure);
      }
    },
  );

  app.get(
    "/auth/session",
    {
      preHandler: app.authenticate,
      config: { policy: "session" },
      schema: {
        security: [{ cookieAuth: [] }],
        response: {
          200: z.object({ email: z.string() }),
          401: errorBody,
        },
      },
    },
    async (request, reply) => {
      // Re-issue the cookie so its Max-Age slides with the server-side idle window.
      const token = readCookie(request.headers.cookie, SESSION_COOKIE)!;
      noStore(reply).header(
        "set-cookie",
        setCookie(SESSION_COOKIE, token, "Strict", store.idleSeconds),
      );
      return { email: request.session!.email };
    },
  );

  app.post(
    "/auth/logout",
    {
      config: { policy: "session" },
      schema: {
        security: [{ cookieAuth: [] }],
        body: emptyBody,
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      store.destroy(readCookie(request.headers.cookie, SESSION_COOKIE));
      return noStore(reply)
        .header("set-cookie", clearCookie(SESSION_COOKIE, "Strict"))
        .code(204)
        .send();
    },
  );
}
