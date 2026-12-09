// Connection settings of the local assistant (AI-1): model endpoint, API key,
// allowed scopes and an on/off switch. Super-admin only. The key is sealed
// with AES-256-GCM (key derived from the server secret) and no route ever
// returns it: reads say only whether one is set. Mail scopes are not in the
// allowed list (decisions D-A6, D-I1: no assistant reads mail content).

import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import { writeAudit } from "../audit.ts";
import type { Db } from "../db/open.ts";
import { errorBodySchema, HttpError } from "../errors.ts";

/** Scopes an assistant may be given. Mail, settings, admin and delete are excluded. */
export const ASSISTANT_SCOPES = [
  "contacts:read",
  "contacts:write",
  "companies:read",
  "companies:write",
  "deals:read",
  "deals:write",
  "tasks:read",
  "tasks:write",
  "notes:read",
  "notes:write",
  "tags:read",
  "tags:write",
  "calendar:read",
  "calendar:write",
] as const;

const ENTITY = "assistant_config";
const KEY_MAX = 512;
const IV_BYTES = 12;
const TAG_BYTES = 16;

const sealKey = (secret: string): Buffer =>
  Buffer.from(hkdfSync("sha256", secret, "assistant-config", "api-key", 32));

export const sealSecret = (secret: string, value: string): string => {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", sealKey(secret), iv);
  const body = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
};

/** The stored key, for the assistant runtime only; never for a route. */
export const openSecret = (secret: string, token: string): string | null => {
  try {
    const raw = Buffer.from(token, "base64url");
    if (raw.length <= IV_BYTES + TAG_BYTES) return null;
    const decipher = createDecipheriv(
      "aes-256-gcm",
      sealKey(secret),
      raw.subarray(0, IV_BYTES),
    );
    decipher.setAuthTag(raw.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
    return Buffer.concat([
      decipher.update(raw.subarray(IV_BYTES + TAG_BYTES)),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return null;
  }
};

const configOut = z.object({
  endpointUrl: z.string().nullable(),
  /** Whether a key is stored. The key itself is never returned. */
  keySet: z.boolean(),
  allowedScopes: z.array(z.enum(ASSISTANT_SCOPES)),
  enabled: z.boolean(),
  updatedAt: z.number().int(),
});
type ConfigOut = z.infer<typeof configOut>;

const endpointUrl = z
  .string()
  .max(2048)
  .refine((v) => {
    try {
      const u = new URL(v);
      return (
        (u.protocol === "https:" || u.protocol === "http:") &&
        u.username === "" &&
        u.password === ""
      );
    } catch {
      return false;
    }
  }, "endpointUrl: must be an http(s) URL without credentials");

const putBody = z
  .object({
    endpointUrl: endpointUrl.nullable(),
    /** Omitted keeps the stored key; a value replaces it. */
    apiKey: z.string().min(1).max(KEY_MAX).optional(),
    clearKey: z.boolean().default(false),
    allowedScopes: z
      .array(z.enum(ASSISTANT_SCOPES))
      .max(ASSISTANT_SCOPES.length),
    enabled: z.boolean(),
  })
  .strict()
  .refine((v) => !(v.apiKey !== undefined && v.clearKey), {
    message: "clearKey: cannot be combined with apiKey",
    path: ["clearKey"],
  });

type Row = {
  endpoint_url: string | null;
  key_sealed: string | null;
  allowed_scopes: string;
  enabled: number;
  updated_at: number;
};

const read = (db: Db): ConfigOut => {
  const row = db
    .prepare("select * from assistant_config where id = 1")
    .get() as Row;
  return {
    endpointUrl: row.endpoint_url,
    keySet: row.key_sealed !== null,
    allowedScopes: JSON.parse(row.allowed_scopes) as ConfigOut["allowedScopes"],
    enabled: row.enabled === 1,
    updatedAt: row.updated_at,
  };
};

/** Server side only: the stored key, opened. Null when none is set. */
export function readAssistantKey(db: Db, secret: string): string | null {
  const row = db
    .prepare("select key_sealed from assistant_config where id = 1")
    .get() as { key_sealed: string | null };
  return row.key_sealed === null ? null : openSecret(secret, row.key_sealed);
}

/** Gate for any assistant work: refuses while the owner has disabled it. */
export function isAssistantEnabled(db: Db): boolean {
  const row = db
    .prepare("select enabled from assistant_config where id = 1")
    .get() as { enabled: number };
  return row.enabled === 1;
}

export function assertAssistantEnabled(db: Db): void {
  if (!isAssistantEnabled(db)) {
    throw new HttpError(409, "The assistant is disabled.");
  }
}

const TEST_TIMEOUT_MS = 5000;

const testOut = z.object({
  ok: z.boolean(),
  /** Fixed message, never built from the key or the remote body. */
  error: z.string().nullable(),
});

/**
 * Minimal request to the configured endpoint (GET <endpoint>/models with the
 * stored key). Private hosts are allowed on purpose (AI-1): the owner runs the
 * model on their own network. The key is never part of the answer.
 */
async function checkConnection(
  endpoint: string | null,
  key: string | null,
  fetcher: typeof fetch,
): Promise<z.infer<typeof testOut>> {
  if (endpoint === null) return { ok: false, error: "No endpoint is set." };
  if (key === null) {
    return { ok: false, error: "No readable key is stored. Enter it again." };
  }
  try {
    const res = await fetcher(`${endpoint.replace(/\/+$/, "")}/models`, {
      headers: { authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(TEST_TIMEOUT_MS),
      redirect: "manual",
    });
    await res.body?.cancel();
    return res.ok
      ? { ok: true, error: null }
      : { ok: false, error: `The model answered HTTP ${res.status}.` };
  } catch (e) {
    const timeout = e instanceof Error && e.name === "TimeoutError";
    return {
      ok: false,
      error: timeout
        ? "The model did not answer in time."
        : "The model could not be reached.",
    };
  }
}

export async function assistantConfigRoutes(
  app: FastifyInstance,
  deps: {
    db: Db;
    actorOf: (request: FastifyRequest) => string | null;
    secret: string;
    now?: () => number;
    fetcher?: typeof fetch;
  },
): Promise<void> {
  const { db, actorOf, secret, now = Date.now, fetcher = fetch } = deps;
  applyPolicy(app, "super-admin");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const url = "/api/admin/assistant-config";
  const tags = ["assistant"];
  const errors = {
    400: errorBodySchema,
    403: errorBodySchema,
  };

  r.get(
    url,
    {
      schema: {
        tags,
        summary: "Assistant connection settings (the key is never returned)",
        response: { 200: configOut, ...errors },
      },
    },
    async () => read(db),
  );

  r.put(
    url,
    {
      schema: {
        tags,
        summary: "Save the assistant connection settings",
        body: putBody,
        response: { 200: configOut, ...errors },
      },
    },
    async (request) => {
      const b = request.body;
      db.transaction(() => {
        const before = read(db);
        const keySealed =
          b.apiKey !== undefined
            ? sealSecret(secret, b.apiKey)
            : b.clearKey
              ? null
              : (
                  db
                    .prepare(
                      "select key_sealed from assistant_config where id = 1",
                    )
                    .get() as { key_sealed: string | null }
                ).key_sealed;
        if (b.enabled && (b.endpointUrl === null || keySealed === null)) {
          throw new HttpError(
            400,
            "enabled: the assistant needs an endpoint and a key.",
          );
        }
        db.prepare(
          `update assistant_config set endpoint_url = ?, key_sealed = ?,
             allowed_scopes = ?, enabled = ?, updated_at = ? where id = 1`,
        ).run(
          b.endpointUrl,
          keySealed,
          JSON.stringify([...new Set(b.allowedScopes)]),
          b.enabled ? 1 : 0,
          now(),
        );
        writeAudit(db, {
          actor: actorOf(request),
          action: "update",
          entity: ENTITY,
          recordId: 1,
          before,
          after: read(db),
        });
      })();
      return read(db);
    },
  );

  r.post(
    `${url}/test`,
    {
      schema: {
        tags,
        summary: "Check the saved connection with one minimal request",
        body: z.object({}).strict().nullish(),
        response: { 200: testOut, ...errors },
      },
    },
    async () => {
      const cfg = read(db);
      return checkConnection(
        cfg.endpointUrl,
        readAssistantKey(db, secret),
        fetcher,
      );
    },
  );

  r.post(
    `${url}/start`,
    {
      schema: {
        tags,
        summary: "Gate for starting assistant work (refused while disabled)",
        body: z.object({}).strict().nullish(),
        response: {
          200: z.object({ ok: z.literal(true) }),
          409: errorBodySchema,
          ...errors,
        },
      },
    },
    async () => {
      assertAssistantEnabled(db);
      return { ok: true as const };
    },
  );
}
