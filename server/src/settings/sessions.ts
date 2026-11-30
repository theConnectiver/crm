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
});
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
      sessions: app.sessions.listFor(
        subjectOf(request),
        readCookie(request.headers.cookie, SESSION_COOKIE),
      ),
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
