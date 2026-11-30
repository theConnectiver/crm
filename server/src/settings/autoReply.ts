// Auto-reply (SV-Settings): the JMAP VacationResponse singleton of the
// account (RFC 8621 section 8), served by Stalwart 1.2.1.

import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import { JmapProtocolError } from "../stalwart/errors.ts";
import {
  accountIdSchema,
  assertSet,
  auditFirst,
  clientOf,
  settingsErrors,
  viaStalwart,
  type SettingsDeps,
} from "./shared.ts";

const SINGLETON = "singleton";
export const AUTO_REPLY_BODY_MAX = 10_000;

const nullableText = (max: number) => z.string().max(max).nullable();
const date = z.string().datetime().nullable();

const autoReplyOut = z.object({
  isEnabled: z.boolean(),
  fromDate: date,
  toDate: date,
  subject: nullableText(255),
  textBody: nullableText(AUTO_REPLY_BODY_MAX),
});
type AutoReply = z.infer<typeof autoReplyOut>;

const putBody = z
  .object({
    isEnabled: z.boolean(),
    fromDate: date.default(null),
    toDate: date.default(null),
    subject: nullableText(255).default(null),
    textBody: nullableText(AUTO_REPLY_BODY_MAX).default(null),
  })
  .strict()
  .refine((v) => !v.isEnabled || (v.textBody ?? "").trim() !== "", {
    message: "textBody: an enabled auto-reply needs a message",
    path: ["textBody"],
  })
  .refine(
    (v) =>
      v.fromDate === null ||
      v.toDate === null ||
      Date.parse(v.fromDate) <= Date.parse(v.toDate),
    { message: "toDate: must not be before fromDate", path: ["toDate"] },
  );

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

const parse = (answer: Record<string, unknown>): AutoReply => {
  const row = Array.isArray(answer.list)
    ? (answer.list[0] as Record<string, unknown> | undefined)
    : undefined;
  if (!row) {
    throw new JmapProtocolError("Invalid JMAP answer: VacationResponse/get");
  }
  return {
    isEnabled: row.isEnabled === true,
    fromDate: str(row.fromDate),
    toDate: str(row.toDate),
    subject: str(row.subject),
    textBody: str(row.textBody),
  };
};

export async function autoReplyRoutes(
  app: FastifyInstance,
  deps: SettingsDeps,
): Promise<void> {
  applyPolicy(app, "own-account");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["settings"];
  const url = "/api/settings/accounts/:accountId/auto-reply";
  const params = z.object({ accountId: accountIdSchema });

  r.get(
    url,
    {
      schema: {
        tags,
        summary: "The auto-reply (vacation response) of the mailbox",
        params,
        response: { 200: autoReplyOut, ...settingsErrors },
      },
    },
    async (request) =>
      viaStalwart(async () =>
        parse(
          await clientOf(request).settings("VacationResponse/get", {
            accountId: request.params.accountId,
            ids: [SINGLETON],
          }),
        ),
      ),
  );

  r.put(
    url,
    {
      schema: {
        tags,
        summary:
          "Turn the auto-reply on or off and set its period, subject and message",
        params,
        body: putBody,
        response: { 200: autoReplyOut, ...settingsErrors },
      },
    },
    async (request) => {
      const { accountId } = request.params;
      auditFirst(deps, request, {
        action: "update",
        entity: "auto_reply",
        before: { accountId },
        after: { isEnabled: request.body.isEnabled },
      });
      return viaStalwart(async () => {
        const client = clientOf(request);
        assertSet(
          await client.settings("VacationResponse/set", {
            accountId,
            update: { [SINGLETON]: request.body },
          }),
        );
        return parse(
          await client.settings("VacationResponse/get", {
            accountId,
            ids: [SINGLETON],
          }),
        );
      });
    },
  );
}
