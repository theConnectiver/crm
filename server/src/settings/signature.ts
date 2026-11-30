// Signature per identity (SV-Settings). The identities are the ML5 ones
// (`Identity/get` of the account of the URL); the signature is written back
// with `Identity/set`, sanitized with the same allow-list as outgoing mail, so
// the composer (which reads it through `listIdentities`) uses it on a new draft.

import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import { HttpError } from "../errors.ts";
import { listIdentities } from "../mail/submit/identities.ts";
import { htmlToText, sanitizeHtml } from "../mail/submit/sanitize.ts";
import {
  accountIdSchema,
  assertSet,
  auditFirst,
  clientOf,
  idSchema,
  settingsErrors,
  viaStalwart,
  type SettingsDeps,
} from "./shared.ts";

/** Largest signature accepted, in characters of HTML. */
export const SIGNATURE_MAX_CHARS = 20_000;

const params = z.object({
  accountId: accountIdSchema,
  identityId: idSchema,
});
const signatureOut = z.object({
  identityId: z.string(),
  email: z.string(),
  signatureHtml: z.string(),
});
const putBody = z
  .object({ html: z.string().max(SIGNATURE_MAX_CHARS) })
  .strict();

export async function signatureRoutes(
  app: FastifyInstance,
  deps: SettingsDeps,
): Promise<void> {
  applyPolicy(app, "own-account");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["settings"];
  const base = "/api/settings/accounts/:accountId/identities/:identityId";

  const find = async (
    request: Parameters<typeof clientOf>[0],
    accountId: string,
    identityId: string,
  ) => {
    const found = (
      await viaStalwart(() => listIdentities(clientOf(request), accountId))
    ).find((i) => i.id === identityId);
    if (!found) throw new HttpError(404, "Identity not found.");
    return found;
  };

  r.get(
    `${base}/signature`,
    {
      schema: {
        tags,
        summary:
          "The signature of one identity of the mailbox (sanitized HTML)",
        params,
        response: { 200: signatureOut, ...settingsErrors },
      },
    },
    async (request) => {
      const { accountId, identityId } = request.params;
      const identity = await find(request, accountId, identityId);
      return {
        identityId,
        email: identity.email,
        signatureHtml: identity.signatureHtml,
      };
    },
  );

  r.put(
    `${base}/signature`,
    {
      schema: {
        tags,
        summary:
          "Set the signature of one identity; an empty string clears it. The new text is used on every new draft",
        params,
        body: putBody,
        response: { 200: signatureOut, ...settingsErrors },
      },
    },
    async (request) => {
      const { accountId, identityId } = request.params;
      const identity = await find(request, accountId, identityId);
      const signatureHtml = sanitizeHtml(request.body.html);
      // Replacing a signature loses the old one: audited first, by length only.
      auditFirst(deps, request, {
        action: "update",
        entity: "identity_signature",
        before: { accountId, identityId },
        after: { length: signatureHtml.length },
      });
      await viaStalwart(async () =>
        assertSet(
          await clientOf(request).submission("Identity/set", {
            accountId,
            update: {
              [identityId]: {
                htmlSignature: signatureHtml,
                textSignature:
                  signatureHtml === "" ? "" : htmlToText(signatureHtml),
              },
            },
          }),
        ),
      );
      return { identityId, email: identity.email, signatureHtml };
    },
  );
}
