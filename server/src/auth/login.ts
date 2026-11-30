// Server-side login (R1): the CRM login page posts email, password and, when
// asked, a TOTP code. Stalwart checks them (see ./stalwart-login.ts); the CRM
// then opens its own session for the matching CRM user. The password is never
// stored or logged. Accounts are never created here.

import { randomBytes } from "node:crypto";
import type { FastifyInstance, FastifyReply } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import type { Config } from "../config.ts";
import type { Db } from "../db/open.ts";
import { errorBodySchema } from "../errors.ts";
import { tooMany } from "../security/guard.ts";
import { createRateLimiter } from "../security/rate-limit.ts";
import { createFailureBudget } from "./login-budget.ts";
import {
  createStalwartLoginClient,
  StalwartLoginUnavailableError,
  type LoginAnswer,
} from "./stalwart-login.ts";
import { SESSION_COOKIE, setCookie, type SessionStore } from "./session.ts";
import { ensureSuperAdmin, findUserByEmail } from "./users.ts";

export const LOGIN_PATH = "/api/auth/login";
export const LOGIN_ATTEMPTS_DEFAULT = 10;
const ATTEMPT_WINDOW_MS = 15 * 60_000;

const bodySchema = z.object({
  email: z.string().trim().min(3).max(254),
  password: z.string().min(1).max(1024),
  totp: z
    .string()
    .trim()
    .regex(/^\d{6,8}$/)
    .optional(),
});
const failureBody = errorBodySchema.extend({
  code: z.enum([
    "invalid_credentials",
    "totp_required",
    "login_unavailable",
    "failure_budget_exhausted",
  ]),
});

export type LoginDeps = {
  config: Config;
  db: Db;
  now: () => number;
  sessions: SessionStore;
  /** Attempts per account and per address in a 15-minute window. */
  maxAttempts?: number;
  /** Run the startup canary when the server is ready. */
  canary?: boolean;
  fetchImpl?: typeof fetch;
};

export async function registerLogin(
  app: FastifyInstance,
  deps: LoginDeps,
): Promise<void> {
  const { config, db, now, sessions } = deps;
  const { login } = config;
  const typed = app.withTypeProvider<ZodTypeProvider>();

  const client = config.stalwartAdmin
    ? createStalwartLoginClient({
        settings: {
          internalUrl: config.stalwartAdmin.internalUrl,
          allowedPublicHosts: config.stalwartAdmin.allowedPublicHosts,
          clientId: login.clientId,
          redirectUri: login.redirectUri,
        },
        fetchImpl: deps.fetchImpl,
      })
    : undefined;
  const budget = createFailureBudget({ db, cap: login.failureCap, now });
  const max = deps.maxAttempts ?? LOGIN_ATTEMPTS_DEFAULT;
  const make = () =>
    createRateLimiter({ max, windowMs: ATTEMPT_WINDOW_MS, now });
  const perAccount = make();
  const perAddress = make();
  let canaryRejected = false;

  const refuse = (
    reply: FastifyReply,
    status: 401 | 503,
    code: z.infer<typeof failureBody>["code"],
    message: string,
  ) =>
    reply
      .header("cache-control", "no-store")
      .code(status)
      .send({
        statusCode: status,
        error: status === 401 ? "Unauthorized" : "Service Unavailable",
        message,
        code,
      });
  const unavailable = (reply: FastifyReply) =>
    refuse(
      reply,
      503,
      "login_unavailable",
      "The sign-in service is unavailable. Try again later.",
    );

  /** One authentication sent to Stalwart, counted against the budget. */
  async function ask(
    input: { email: string; password: string; mfaToken?: string },
    log: FastifyInstance["log"],
  ): Promise<LoginAnswer | "budget" | "unavailable"> {
    const slot = budget.reserve();
    if (slot === undefined) {
      log.error(
        { used: budget.used(), cap: budget.cap },
        "stalwart_auth_budget_exhausted",
      );
      return "budget";
    }
    try {
      const answer = await client!.check(input);
      if (answer !== "failure") budget.release(slot);
      return answer;
    } catch (error) {
      budget.release(slot);
      if (!(error instanceof StalwartLoginUnavailableError)) throw error;
      log.warn({ reason: error.message }, "stalwart_login_unavailable");
      return "unavailable";
    }
  }

  typed.post(
    LOGIN_PATH,
    {
      schema: {
        security: [],
        body: bodySchema,
        response: {
          200: z.object({
            email: z.string(),
            role: z.enum(["super-admin", "user"]),
          }),
          401: failureBody,
          503: failureBody,
        },
      },
    },
    async (request, reply) => {
      const email = request.body.email.toLowerCase();
      const counts = [perAddress.hit(request.ip), perAccount.hit(email)];
      const over = counts.find((c) => !c.allowed);
      if (over) tooMany(reply, over.retryAfterSeconds);

      if (!client || canaryRejected) return unavailable(reply);

      let answer = await ask(
        { email, password: request.body.password },
        request.log,
      );
      if (answer === "mfaRequired") {
        if (!request.body.totp) {
          return refuse(
            reply,
            401,
            "totp_required",
            "Enter the code from your authenticator app.",
          );
        }
        answer = await ask(
          {
            email,
            password: request.body.password,
            mfaToken: request.body.totp,
          },
          request.log,
        );
      }
      if (answer === "budget") {
        return refuse(
          reply,
          503,
          "failure_budget_exhausted",
          "Sign-in is paused to protect the mail server. Try again later.",
        );
      }
      if (answer === "unavailable") return unavailable(reply);

      // Idempotent; here rather than at startup so it needs no table until a login.
      if (answer === "success") {
        ensureSuperAdmin(
          db,
          {
            email: login.superAdminEmail,
            accountId: login.superAdminAccountId,
          },
          now(),
        );
      }
      const user =
        answer === "success" ? findUserByEmail(db, email) : undefined;
      if (!user) {
        if (answer === "success") {
          request.log.info("login refused: no CRM user for this account");
        }
        return refuse(
          reply,
          401,
          "invalid_credentials",
          "Email, password or code is wrong.",
        );
      }
      const token = sessions.create(
        { subject: user.stalwartAccountId, email: user.email },
        { onePerUser: true },
      );
      return reply
        .header("cache-control", "no-store")
        .header(
          "set-cookie",
          setCookie(SESSION_COOKIE, token, "Strict", sessions.idleSeconds),
        )
        .send({ email: user.email, role: user.role });
    },
  );

  // Startup canary: a random account with a random password must answer
  // `failure`. Any other answer means the endpoint changed: logins stop (503)
  // until the next start. It counts as one failure in the budget.
  if (deps.canary && client) {
    app.addHook("onReady", async () => {
      const slot = budget.reserve();
      if (slot === undefined) return;
      try {
        const answer = await client.check({
          email: `canary-${randomBytes(6).toString("hex")}@canary.invalid`,
          password: randomBytes(18).toString("base64url"),
        });
        if (answer !== "failure") {
          budget.release(slot);
          canaryRejected = true;
          app.log.error({ answer }, "stalwart_login_canary_failed");
        }
      } catch (error) {
        budget.release(slot);
        if (!(error instanceof StalwartLoginUnavailableError)) throw error;
        app.log.warn(
          { reason: error.message },
          "stalwart_login_canary_unreachable",
        );
      }
    });
  }
}
