// eslint-disable-next-line @typescript-eslint/no-unused-vars -- used by the module augmentation below
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import {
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
import { ENTITY_NAMES } from "../records/entities.ts";
import { accessOf } from "./roles.ts";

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
  const store = createSessionStore({
    db: deps.db,
    secret: config.sessionSecret,
    idleMs: config.sessionIdleMs,
    maxMs: config.sessionMaxMs,
    now: deps.now,
  });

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

  app.get(
    "/auth/session",
    {
      preHandler: app.authenticate,
      config: { policy: "session" },
      schema: {
        security: [{ cookieAuth: [] }],
        response: {
          200: z.object({ email: z.string(), readable: z.array(z.string()) }),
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
      const email = request.session!.email;
      // Entities the role may read, so the menu hides the rest. The records
      // routes stay the authority and still answer 403.
      const access = accessOf(deps.db, email);
      const readable = access
        ? ENTITY_NAMES.filter((name) => access.grant(name, "read"))
        : [];
      return { email, readable };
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
