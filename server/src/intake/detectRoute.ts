import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import type { Db } from "../db/open.ts";
import { HttpError } from "../errors.ts";
import {
  accountIdSchema,
  actorOf,
  errors,
  viaStalwart,
} from "../mail/routes/mailboxes.ts";
import type { StalwartAdminClient } from "../stalwart/admin/index.ts";
import { stalwartAs } from "../stalwart/admin/index.ts";
import { JmapProtocolError } from "../stalwart/errors.ts";
import {
  MAX_TEXT_CHARS,
  detectFrenchAppointments,
} from "./frenchAppointments.ts";
import {
  findUserId,
  readOutcome,
  SUGGESTION_OUTCOMES,
} from "./suggestionOutcome.ts";

const idSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid id");

/** Bytes of text body asked of Stalwart (the detector reads at most 64 KB). */
const MAX_BODY_BYTES = 64 * 1024;

const candidateSchema = z.object({
  start: z.string().describe("Europe/Paris, e.g. 2026-12-08T14:00:00+01:00"),
  end: z.string().optional(),
  allDay: z.literal(false),
  title: z.string(),
  place: z.string().optional(),
  sourceSpan: z.object({
    start: z.number(),
    end: z.number(),
    text: z.string(),
  }),
});

const resultSchema = z.object({
  messageId: z.string(),
  candidates: z.array(candidateSchema),
  outcome: z
    .enum(SUGGESTION_OUTCOMES)
    .nullable()
    .describe(
      "What the caller already did with the suggestion; candidates are empty once it is set",
    ),
});

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** The `text/plain` body of one message and its date; undefined when the message is unknown. */
async function readPlainText(
  admin: StalwartAdminClient,
  accountId: string,
  messageId: string,
): Promise<{ text: string; receivedAt: Date | null } | undefined> {
  const answer = await admin.mail("Email/get", {
    accountId,
    ids: [messageId],
    properties: ["id", "receivedAt", "textBody", "bodyValues"],
    fetchTextBodyValues: true,
    maxBodyValueBytes: MAX_BODY_BYTES,
  });
  if (!Array.isArray(answer.list)) {
    throw new JmapProtocolError("Invalid JMAP answer: Email/get list");
  }
  const email = answer.list.find(isObject);
  if (!email) return undefined;
  const values = isObject(email.bodyValues) ? email.bodyValues : {};
  const body = Array.isArray(email.textBody) ? email.textBody : [];
  // HTML is never parsed here: a message with no text/plain part gives no text.
  const text = body
    .filter(isObject)
    .filter((p) => /^text\/plain$/i.test(String(p.type ?? "")))
    .map((p) => {
      const v = values[String(p.partId ?? "")];
      return isObject(v) && typeof v.value === "string" ? v.value : "";
    })
    .join("\n")
    .slice(0, MAX_TEXT_CHARS);
  const received =
    typeof email.receivedAt === "string" ? new Date(email.receivedAt) : null;
  return {
    text,
    receivedAt: received && !Number.isNaN(received.getTime()) ? received : null,
  };
}

/** Appointments proposed in the text of one message (guard policy `own-account`). */
export async function intakeDetectRoutes(
  app: FastifyInstance,
  options: { now: () => number; db: Db },
): Promise<void> {
  applyPolicy(app, "own-account");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const schema = {
    tags: ["intake"],
    summary:
      "Appointments proposed in the plain text of a message (French), read from the message date in Europe/Paris; nothing is created",
    params: z.object({ accountId: accountIdSchema, messageId: idSchema }),
    response: { 200: resultSchema, ...errors },
  };
  const postSchema = { ...schema, body: z.object({}).strict().nullish() };

  const handler = async (request: FastifyRequest) => {
    // Already validated by the route's params schema.
    const { accountId, messageId } = request.params as {
      accountId: string;
      messageId: string;
    };
    const admin = stalwartAs(actorOf(request));
    const message = await viaStalwart(() =>
      readPlainText(admin, accountId, messageId),
    );
    if (!message) throw new HttpError(404, "Not found.");
    const now = new Date(options.now());
    // A suggestion the caller already added or dismissed is not proposed again.
    const userId = findUserId(options.db, request);
    const outcome =
      userId === undefined ? null : readOutcome(options.db, userId, messageId);
    const candidates = outcome
      ? []
      : detectFrenchAppointments(message.text, {
          referenceDate: message.receivedAt ?? now,
          now,
        });
    return { messageId, candidates, outcome };
  };

  const path = "/api/mail/accounts/:accountId/messages/:messageId/appointments";
  r.get(path, { schema }, async (request, reply) =>
    reply
      .header("cache-control", "private, no-store")
      .send(await handler(request)),
  );
  r.post(path, { schema: postSchema }, async (request, reply) =>
    reply
      .header("cache-control", "private, no-store")
      .send(await handler(request)),
  );
}
