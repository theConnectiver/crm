import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { writeAudit } from "../audit.ts";
import { applyPolicy } from "../auth/policy.ts";
import type { Db } from "../db/open.ts";
import type { SpamClassifier, SpamSettings } from "../stalwart/admin/index.ts";
import { adminErrors } from "./domains.ts";
import { adminClient, notFound, viaStalwart } from "./shared.ts";

/** Id of a Stalwart settings object: there is exactly one of each. */
const SINGLETON = "singleton";

const SETTINGS_PROPERTIES = [
  "enable",
  "scoreSpam",
  "scoreReject",
  "scoreDiscard",
  "greylistFor",
  "trustContacts",
  "trustReplies",
];

// `model` (the trained classifier) is large and not a setting: never read.
const LEARNING_PROPERTIES = [
  "learnHamFromCard",
  "learnHamFromReply",
  "learnSpamFromRblHits",
  "learnSpamFromTraps",
  "minHamSamples",
  "minSpamSamples",
  "holdSamplesFor",
  "reservoirCapacity",
  "trainInterval",
];

const score = z.number().min(-100).max(100);
const durationMs = z.number().int().min(0);

export const spamSettingsSchema = z.object({
  enabled: z.boolean(),
  /** Score from which a message is marked as spam (goes to Junk). */
  scoreSpam: z.number(),
  /** Score from which a message is rejected at the SMTP stage. */
  scoreReject: z.number(),
  /** Score from which a message is discarded silently. */
  scoreDiscard: z.number(),
  /** Greylisting delay in milliseconds; null when greylisting is off. */
  greylistForMs: z.number().nullable(),
  trustContacts: z.boolean(),
  trustReplies: z.boolean(),
});
export type SpamSettingsView = z.infer<typeof spamSettingsSchema>;

const settingsPatch = z
  .object({
    enabled: z.boolean(),
    scoreSpam: score,
    scoreReject: score,
    scoreDiscard: score,
    greylistForMs: durationMs.nullable(),
    trustContacts: z.boolean(),
    trustReplies: z.boolean(),
  })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, "at least one field is required");

export const toSettingsView = (s: Partial<SpamSettings>): SpamSettingsView =>
  spamSettingsSchema.parse({
    enabled: s.enable,
    scoreSpam: s.scoreSpam,
    scoreReject: s.scoreReject,
    scoreDiscard: s.scoreDiscard,
    greylistForMs: s.greylistFor ?? null,
    trustContacts: s.trustContacts,
    trustReplies: s.trustReplies,
  });

const settingsToStalwart = (p: z.infer<typeof settingsPatch>) => ({
  ...(p.enabled !== undefined ? { enable: p.enabled } : {}),
  ...(p.scoreSpam !== undefined ? { scoreSpam: p.scoreSpam } : {}),
  ...(p.scoreReject !== undefined ? { scoreReject: p.scoreReject } : {}),
  ...(p.scoreDiscard !== undefined ? { scoreDiscard: p.scoreDiscard } : {}),
  ...(p.greylistForMs !== undefined ? { greylistFor: p.greylistForMs } : {}),
  ...(p.trustContacts !== undefined ? { trustContacts: p.trustContacts } : {}),
  ...(p.trustReplies !== undefined ? { trustReplies: p.trustReplies } : {}),
});

export const learningSchema = z.object({
  learnHamFromCard: z.boolean(),
  learnHamFromReply: z.boolean(),
  /** Distinct DNSBL hits needed to learn a spam automatically; 0 is off. */
  learnSpamFromRblHits: z.number(),
  learnSpamFromTraps: z.boolean(),
  minHamSamples: z.number(),
  minSpamSamples: z.number(),
  holdSamplesForMs: z.number(),
  reservoirCapacity: z.number(),
  /** Training interval in milliseconds; null when training is manual. */
  trainIntervalMs: z.number().nullable(),
  /** Training samples the server holds right now. */
  samples: z.number(),
});
export type LearningView = z.infer<typeof learningSchema>;

const learningPatch = z
  .object({
    learnHamFromCard: z.boolean(),
    learnHamFromReply: z.boolean(),
    learnSpamFromRblHits: z.number().int().min(0).max(100),
    learnSpamFromTraps: z.boolean(),
    minHamSamples: z.number().int().min(1).max(10_000),
    minSpamSamples: z.number().int().min(1).max(10_000),
    holdSamplesForMs: durationMs,
    reservoirCapacity: z.number().int().min(100).max(100_000),
    trainIntervalMs: durationMs.nullable(),
  })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, "at least one field is required");

export const toLearningView = (
  c: Partial<SpamClassifier>,
  samples: number,
): LearningView =>
  learningSchema.parse({
    learnHamFromCard: c.learnHamFromCard,
    learnHamFromReply: c.learnHamFromReply,
    learnSpamFromRblHits: c.learnSpamFromRblHits,
    learnSpamFromTraps: c.learnSpamFromTraps,
    minHamSamples: c.minHamSamples,
    minSpamSamples: c.minSpamSamples,
    holdSamplesForMs: c.holdSamplesFor,
    reservoirCapacity: c.reservoirCapacity,
    trainIntervalMs: c.trainInterval ?? null,
    samples,
  });

const learningToStalwart = (p: z.infer<typeof learningPatch>) => {
  const { holdSamplesForMs, trainIntervalMs, ...same } = p;
  return {
    ...same,
    ...(holdSamplesForMs !== undefined
      ? { holdSamplesFor: holdSamplesForMs }
      : {}),
    ...(trainIntervalMs !== undefined
      ? { trainInterval: trainIntervalMs }
      : {}),
  };
};

/** Spam thresholds (SpamSettings) and learning (SpamClassifier), SV-System. */
export async function spamRoutes(
  app: FastifyInstance,
  {
    db,
    actorOf,
  }: { db: Db; actorOf: (request: FastifyRequest) => string | null },
): Promise<void> {
  applyPolicy(app, "super-admin");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["admin"];

  const loadSettings = async (request: FastifyRequest) => {
    const { list } = await viaStalwart(() =>
      adminClient(request).get("x:SpamSettings", [SINGLETON], {
        properties: SETTINGS_PROPERTIES,
      }),
    );
    if (!list[0]) throw notFound("Spam settings");
    return toSettingsView(list[0]);
  };

  const loadLearning = async (request: FastifyRequest) => {
    const admin = adminClient(request);
    const [{ list }, samples] = await viaStalwart(() =>
      Promise.all([
        admin.get("x:SpamClassifier", [SINGLETON], {
          properties: LEARNING_PROPERTIES,
        }),
        admin.query("x:SpamTrainingSample", { limit: 1 }),
      ]),
    );
    if (!list[0]) throw notFound("Spam learning settings");
    return toLearningView(list[0], samples.total ?? samples.ids.length);
  };

  r.get(
    "/api/admin/spam/settings",
    {
      schema: {
        tags,
        summary: "Spam thresholds, greylisting and trust options",
        response: { 200: spamSettingsSchema, ...adminErrors },
      },
    },
    async (request) => loadSettings(request),
  );

  r.patch(
    "/api/admin/spam/settings",
    {
      schema: {
        tags,
        summary: "Change spam thresholds, greylisting and trust options",
        body: settingsPatch,
        response: { 200: spamSettingsSchema, ...adminErrors },
      },
    },
    async (request) => {
      const before = await loadSettings(request);
      await viaStalwart(() =>
        adminClient(request).set("x:SpamSettings", {
          update: { [SINGLETON]: settingsToStalwart(request.body) },
        }),
      );
      const after = await loadSettings(request);
      writeAudit(db, {
        actor: actorOf(request),
        action: "update",
        entity: "stalwart_spam_settings",
        recordId: 0,
        before,
        after,
      });
      return after;
    },
  );

  r.get(
    "/api/admin/spam/learning",
    {
      schema: {
        tags,
        summary: "Spam learning options and the number of training samples",
        response: { 200: learningSchema, ...adminErrors },
      },
    },
    async (request) => loadLearning(request),
  );

  r.patch(
    "/api/admin/spam/learning",
    {
      schema: {
        tags,
        summary: "Change the spam learning options",
        body: learningPatch,
        response: { 200: learningSchema, ...adminErrors },
      },
    },
    async (request) => {
      const before = await loadLearning(request);
      await viaStalwart(() =>
        adminClient(request).set("x:SpamClassifier", {
          update: { [SINGLETON]: learningToStalwart(request.body) },
        }),
      );
      const after = await loadLearning(request);
      writeAudit(db, {
        actor: actorOf(request),
        action: "update",
        entity: "stalwart_spam_learning",
        recordId: 0,
        before,
        after,
      });
      return after;
    },
  );
}
