// CRM sessions of the signed-in user (SV-Settings): list and revoke. A session
// is named by a public id (a prefix of its keyed digest, see auth/session.ts);
// the cookie value never leaves the browser. Revoking works only on the
// caller's own sessions: another user's id is a 404.

import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import { HttpError } from "../errors.ts";
import { SESSION_COOKIE, readCookie } from "../auth/session.ts";
import { auditFirst, settingsErrors, type SettingsDeps } from "./shared.ts";

const sessionOut = z.object({
  id: z.string(),
  createdAt: z.number().int().describe("Unix ms"),
  lastSeenAt: z.number().int().describe("Unix ms"),
  current: z.boolean().describe("The session that made this request"),
  device: z
    .string()
    .nullable()
    .describe("Operating system or device read from the user agent, or null"),
  browser: z
    .string()
    .nullable()
    .describe("Browser read from the user agent, or null"),
});

// First match wins. Order matters: an iPhone and an Android user agent also
// say "Mac OS X" / "Linux", and Edge, Opera and Samsung Internet also say "Chrome".
const DEVICES: [RegExp, string][] = [
  [/iPhone/, "iPhone"],
  [/iPad/, "iPad"],
  [/Android/, "Android"],
  [/Windows/, "Windows"],
  [/CrOS/, "ChromeOS"],
  [/Macintosh|Mac OS X/, "Mac"],
  [/Linux/, "Linux"],
];
const BROWSERS: [RegExp, string][] = [
  [/Edg(?:e|A|iOS)?\//, "Edge"],
  [/OPR\/|Opera/, "Opera"],
  [/Firefox\/|FxiOS\//, "Firefox"],
  [/SamsungBrowser\//, "Samsung Internet"],
  [/Chrome\/|CriOS\//, "Chrome"],
  [/Safari\//, "Safari"],
];

/**
 * The device and browser a stored user agent names; null for a part that is not
 * recognised (the screen writes the words for "unknown"). The raw header is
 * never sent to the browser.
 */
export function deviceLabel(userAgent: string | null | undefined): {
  device: string | null;
  browser: string | null;
} {
  const ua = userAgent ?? "";
  return {
    device: DEVICES.find(([pattern]) => pattern.test(ua))?.[1] ?? null,
    browser: BROWSERS.find(([pattern]) => pattern.test(ua))?.[1] ?? null,
  };
}
const params = z.object({
  id: z.string().regex(/^[0-9a-f]{24}$/, "Invalid session id"),
});

export async function sessionRoutes(
  app: FastifyInstance,
  deps: SettingsDeps,
): Promise<void> {
  applyPolicy(app, "session");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["settings"];

  const subjectOf = (request: Parameters<SettingsDeps["actorOf"]>[0]) => {
    const p = request.principal;
    if (p?.kind !== "session") {
      throw new HttpError(403, "This route needs a session.");
    }
    return p.subject;
  };

  r.get(
    "/api/settings/sessions",
    {
      schema: {
        tags,
        summary: "The signed-in user's live CRM sessions",
        response: {
          200: z.object({ sessions: z.array(sessionOut) }),
          ...settingsErrors,
        },
      },
    },
    async (request) => ({
      sessions: app.sessions
        .listFor(
          subjectOf(request),
          readCookie(request.headers.cookie, SESSION_COOKIE),
        )
        .map(({ userAgent, ...session }) => ({
          ...session,
          ...deviceLabel(userAgent),
        })),
    }),
  );

  r.delete(
    "/api/settings/sessions/:id",
    {
      schema: {
        tags,
        summary:
          "End one of the signed-in user's sessions (audited first); the browser holding it is signed out",
        params,
        response: { 204: z.null(), ...settingsErrors },
      },
    },
    async (request, reply) => {
      const subject = subjectOf(request);
      const { id } = request.params;
      const known = app.sessions
        .listFor(subject, undefined)
        .some((s) => s.id === id);
      if (!known) throw new HttpError(404, "Session not found.");
      auditFirst(deps, request, {
        action: "delete",
        entity: "crm_session",
        before: { subject, sessionId: id },
      });
      app.sessions.revokeFor(subject, id);
      return reply.code(204).send(null);
    },
  );
}
