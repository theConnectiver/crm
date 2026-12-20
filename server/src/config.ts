import { z } from "zod";
import {
  SESSION_SECRET_MIN_LENGTH,
  SessionSecretError,
  resolveSessionSecret,
  type SessionSecretSource,
} from "./session-secret.ts";
import {
  VapidKeysError,
  resolveVapidKeys,
  type VapidKeysSource,
} from "./push/vapidKeys.ts";
import {
  backupEnvShape,
  toBackupSettings,
  toRestoreDrillSettings,
  type BackupSettings,
  type RestoreDrillSettings,
} from "./ops/settings.ts";
import { AdminKey, redactAdminKey } from "./stalwart/admin/key.ts";
import { internalUrlProblem } from "./stalwart/admin/internal-host.ts";

// Names of the variables whose values must never reach a log line.
export const SECRET_ENV_KEYS = [
  "SESSION_SECRET",
  "STALWART_SERVICE_TOKEN",
  "VAPID_PRIVATE_KEY",
] as const;

// `leadingByte` (optional) pins the first byte of the decoded value.
const base64urlBytes = (
  length: number,
  message: string,
  leadingByte?: number,
) =>
  z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .string()
      .regex(/^[A-Za-z0-9_-]+$/, "must be base64url")
      .refine((value) => {
        const bytes = Buffer.from(value, "base64url");
        return (
          bytes.length === length &&
          (leadingByte === undefined || bytes[0] === leadingByte)
        );
      }, message)
      .optional(),
  );

const hostList = z
  .string()
  .transform((value) =>
    value
      .split(",")
      .map((host) => host.trim().toLowerCase())
      .filter((host) => host.length > 0),
  )
  .pipe(
    z.array(
      z
        .string()
        .regex(
          /^[a-z0-9.-]+$/,
          "must be a bare host name without scheme or port",
        ),
    ),
  );

const envSchema = z
  .object({
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("production"),
    HOST: z.string().min(1).default("127.0.0.1"),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    LOG_LEVEL: z
      .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
      .default("info"),
    DATABASE_PATH: z.string().min(1),
    // Built front (Vite `dist`) to serve; unset means API only.
    STATIC_DIR: z.string().min(1).optional(),
    // Optional: unset (or empty) means the secret file next to the database.
    SESSION_SECRET: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z
        .string()
        .min(
          SESSION_SECRET_MIN_LENGTH,
          `must be at least ${SESSION_SECRET_MIN_LENGTH} characters`,
        )
        .optional(),
    ),
    STALWART_SERVICE_TOKEN: z.string().min(1).optional(),
    // Base URL of Stalwart (JMAP session and API). Its host must be in
    // EGRESS_ALLOWED_HOSTS.
    STALWART_URL: z.url().default("https://mail.cosmohpi.com"),
    // Administration client (K1). Internal address of Stalwart, reached over
    // the server's own network only; never the public URL. Both variables or
    // neither. The key is boxed in Config (never a plain string) and is not
    // part of `secretValues`: the log masker gets the box instead.
    STALWART_INTERNAL_URL: z.url().optional(),
    STALWART_ADMIN_KEY: z
      .string()
      .min(16, "must be at least 16 characters")
      .optional(),
    // Public address of this API, shown on the AI access page (SV-AIAccess).
    API_PUBLIC_URL: z.url().optional(),
    // Public host names the internal URL may use (default: none).
    STALWART_INTERNAL_ALLOW_PUBLIC_HOSTS: hostList.default(() => []),
    // Server-side login (R1). The super admin comes from configuration.
    SUPER_ADMIN_EMAIL: z.string().min(3).default("admin@cosmohpi.com"),
    SUPER_ADMIN_ACCOUNT_ID: z.string().min(1).default("g"),
    // OAuth client registered at Stalwart for the login check (never followed).
    STALWART_LOGIN_CLIENT_ID: z.string().min(1).default("crm-login"),
    STALWART_LOGIN_REDIRECT_URI: z
      .url()
      .default("http://127.0.0.1:9/crm-login"),
    // Cap on failed sign-ins sent to Stalwart per sliding 24 h (it bans at 100).
    STALWART_AUTH_FAILURE_CAP: z.coerce.number().int().min(1).default(40),
    EGRESS_ALLOWED_HOSTS: hostList.default(() => ["mail.cosmohpi.com"]),
    // Hosts an automation webhook may call (CRM-2). Separate from the Stalwart
    // allowlist; empty by default, so no webhook leaves until the operator opts in.
    AUTOMATION_WEBHOOK_HOSTS: hostList.default(() => []),
    // Folder of the uploaded files (kept 0700, files 0600).
    ATTACHMENTS_DIR: z.string().min(1).default("/data/attachments"),
    ATTACHMENTS_MAX_BYTES: z.coerce
      .number()
      .int()
      .min(1)
      .default(25 * 1024 * 1024),
    // Mail composer (ML5): largest attachment accepted by the upload route,
    // and the most recipients (To, Cc and Bcc together) of one message.
    MAIL_ATTACHMENT_MAX_BYTES: z.coerce
      .number()
      .int()
      .min(1)
      .default(25 * 1024 * 1024),
    MAIL_MAX_RECIPIENTS: z.coerce.number().int().min(1).default(100),
    // Web Push. Both keys unset: a generated pair is kept next to the database.
    // The subject defaults to mailto: plus the super admin email.
    VAPID_PUBLIC_KEY: base64urlBytes(
      65,
      "must be an uncompressed P-256 point (65 bytes starting with 0x04)",
      0x04,
    ),
    VAPID_PRIVATE_KEY: base64urlBytes(32, "must be 32 bytes (P-256 scalar)"),
    VAPID_SUBJECT: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z
        .string()
        .regex(/^(mailto:|https:\/\/).+/, "must start with mailto: or https:")
        .optional(),
    ),
    ...backupEnvShape,
    SESSION_IDLE_MINUTES: z.coerce.number().int().min(1).default(43200),
    // Absolute session lifetime, whatever the activity.
    SESSION_MAX_HOURS: z.coerce.number().int().min(1).default(2160),
    // Number of trusted proxy hops in front of the server (0 = none). The
    // client address is then read that many entries from the right of
    // X-Forwarded-For. Never a boolean: "true" would trust a forged header.
    // Default: 1 in production (one reverse proxy), 0 otherwise.
    // Hours a held action waits for a person before it expires (default 7 days).
    APPROVAL_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(168),
    // Most pending actions one grant or key may hold at once.
    APPROVAL_MAX_PENDING: z.coerce.number().int().min(1).max(1000).default(20),
    TRUST_PROXY: z
      .string()
      .regex(/^\d{1,2}$/, "must be a number of trusted proxy hops (0, 1, 2...)")
      .optional(),
  })
  .superRefine((env, ctx) => {
    if (
      Boolean(env.STALWART_INTERNAL_URL) !== Boolean(env.STALWART_ADMIN_KEY)
    ) {
      ctx.addIssue({
        code: "custom",
        path: [
          env.STALWART_INTERNAL_URL
            ? "STALWART_ADMIN_KEY"
            : "STALWART_INTERNAL_URL",
        ],
        message: "STALWART_INTERNAL_URL and STALWART_ADMIN_KEY go together",
      });
    }
    if (env.STALWART_INTERNAL_URL) {
      const problem = internalUrlProblem(
        env.STALWART_INTERNAL_URL,
        env.STALWART_INTERNAL_ALLOW_PUBLIC_HOSTS,
      );
      if (problem) {
        ctx.addIssue({
          code: "custom",
          path: ["STALWART_INTERNAL_URL"],
          message: problem,
        });
      }
    }
    // Tokens and codes travel over this URL: plain http only in tests.
    for (const key of ["STALWART_URL"] as const) {
      const value = env[key];
      if (value && env.NODE_ENV !== "test" && !value.startsWith("https://")) {
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: "must use https",
        });
      }
    }
  });

export type Config = {
  nodeEnv: "development" | "test" | "production";
  host: string;
  port: number;
  logLevel: string;
  databasePath: string;
  staticDir?: string;
  sessionSecret: string;
  /** Where sessionSecret came from (for an operator log line, never the value). */
  sessionSecretSource: SessionSecretSource;
  /** Secret file path when the secret is read from or created in a file. */
  sessionSecretPath?: string;
  stalwartServiceToken?: string;
  stalwartUrl: string;
  /** Unset: the administration client is not configured. */
  stalwartAdmin?: {
    internalUrl: string;
    /** Boxed: prints as [REDACTED]; only server/src/stalwart/admin/ unwraps it. */
    key: AdminKey;
    /** Masks the key in a text; handed to the log masker. */
    mask: (text: string) => string;
    allowedPublicHosts: string[];
  };
  login: {
    superAdminEmail: string;
    superAdminAccountId: string;
    clientId: string;
    redirectUri: string;
    failureCap: number;
  };
  egressAllowedHosts: string[];
  /** Hosts an automation webhook may call (CRM-2). */
  automationWebhookHosts: string[];
  /** Public address of the API, or undefined when not configured. */
  apiPublicUrl: string | undefined;
  sessionIdleMs: number;
  sessionMaxMs: number;
  backup: BackupSettings;
  restoreDrill: RestoreDrillSettings;
  attachments: { dir: string; maxBytes: number };
  mail: { attachmentMaxBytes: number; maxRecipients: number };
  /** Web Push: keys from the environment or the generated key file. */
  push: { publicKey: string; privateKey: string; subject: string };
  pushKeysSource: VapidKeysSource;
  /** Path of the generated key file; unset when both keys are given. */
  pushKeysPath: string | undefined;
  /** Approval queue limits: expiry delay of a held action and cap of pending ones per grant. */
  approvals: { ttlMs: number; maxPending: number };
  /** Trusted reverse-proxy hops; 0 ignores X-Forwarded-For. */
  trustProxy: number;
  /** Every secret value currently configured, for log masking. */
  secretValues: string[];
};

export class ConfigError extends Error {}

/** Parse and validate the environment. Messages name variables, never values. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map(
      (issue) => `${issue.path.join(".") || "env"}: ${issue.message}`,
    );
    throw new ConfigError(`Invalid configuration:\n- ${problems.join("\n- ")}`);
  }
  const e = parsed.data;
  let secret;
  try {
    secret = resolveSessionSecret(e.SESSION_SECRET, e.DATABASE_PATH);
  } catch (error) {
    if (error instanceof SessionSecretError)
      throw new ConfigError(error.message);
    throw error;
  }
  let vapid;
  try {
    vapid = resolveVapidKeys(e, e.DATABASE_PATH);
  } catch (error) {
    if (error instanceof VapidKeysError) throw new ConfigError(error.message);
    throw error;
  }
  const secretByKey: Record<
    (typeof SECRET_ENV_KEYS)[number],
    string | undefined
  > = {
    SESSION_SECRET: secret.value,
    STALWART_SERVICE_TOKEN: e.STALWART_SERVICE_TOKEN,
    VAPID_PRIVATE_KEY: vapid.privateKey,
  };
  const adminKey =
    e.STALWART_INTERNAL_URL && e.STALWART_ADMIN_KEY
      ? new AdminKey(e.STALWART_ADMIN_KEY)
      : undefined;
  return {
    nodeEnv: e.NODE_ENV,
    host: e.HOST,
    port: e.PORT,
    logLevel: e.LOG_LEVEL,
    databasePath: e.DATABASE_PATH,
    staticDir: e.STATIC_DIR,
    sessionSecret: secret.value,
    sessionSecretSource: secret.source,
    sessionSecretPath: secret.path,
    stalwartServiceToken: e.STALWART_SERVICE_TOKEN,
    stalwartUrl: e.STALWART_URL.replace(/\/+$/, ""),
    stalwartAdmin: adminKey
      ? {
          internalUrl: e.STALWART_INTERNAL_URL!.replace(/\/+$/, ""),
          key: adminKey,
          mask: (text: string) => redactAdminKey(adminKey, text),
          allowedPublicHosts: e.STALWART_INTERNAL_ALLOW_PUBLIC_HOSTS,
        }
      : undefined,
    login: {
      superAdminEmail: e.SUPER_ADMIN_EMAIL.toLowerCase(),
      superAdminAccountId: e.SUPER_ADMIN_ACCOUNT_ID,
      clientId: e.STALWART_LOGIN_CLIENT_ID,
      redirectUri: e.STALWART_LOGIN_REDIRECT_URI,
      failureCap: e.STALWART_AUTH_FAILURE_CAP,
    },
    egressAllowedHosts: e.EGRESS_ALLOWED_HOSTS,
    automationWebhookHosts: e.AUTOMATION_WEBHOOK_HOSTS,
    apiPublicUrl: e.API_PUBLIC_URL?.replace(/\/+$/, ""),
    backup: toBackupSettings(e, e.DATABASE_PATH),
    restoreDrill: toRestoreDrillSettings(e),
    attachments: { dir: e.ATTACHMENTS_DIR, maxBytes: e.ATTACHMENTS_MAX_BYTES },
    mail: {
      attachmentMaxBytes: e.MAIL_ATTACHMENT_MAX_BYTES,
      maxRecipients: e.MAIL_MAX_RECIPIENTS,
    },
    push: {
      publicKey: vapid.publicKey,
      privateKey: vapid.privateKey,
      subject: e.VAPID_SUBJECT ?? `mailto:${e.SUPER_ADMIN_EMAIL}`,
    },
    pushKeysSource: vapid.source,
    pushKeysPath: vapid.path,
    sessionIdleMs: e.SESSION_IDLE_MINUTES * 60_000,
    sessionMaxMs: e.SESSION_MAX_HOURS * 3_600_000,
    approvals: {
      ttlMs: e.APPROVAL_TTL_HOURS * 3_600_000,
      maxPending: e.APPROVAL_MAX_PENDING,
    },
    trustProxy: Number(e.TRUST_PROXY ?? (e.NODE_ENV === "production" ? 1 : 0)),
    secretValues: SECRET_ENV_KEYS.map((key) => secretByKey[key]).filter(
      (value): value is string => typeof value === "string",
    ),
  };
}
