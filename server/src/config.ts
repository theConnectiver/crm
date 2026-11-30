import { z } from "zod";
import {
  SESSION_SECRET_MIN_LENGTH,
  SessionSecretError,
  resolveSessionSecret,
  type SessionSecretSource,
} from "./session-secret.ts";
import {
  backupEnvShape,
  toBackupSettings,
  type BackupSettings,
} from "./ops/settings.ts";
import { AdminKey, redactAdminKey } from "./stalwart/admin/key.ts";
import { internalUrlProblem } from "./stalwart/admin/internal-host.ts";

// Names of the variables whose values must never reach a log line.
export const SECRET_ENV_KEYS = [
  "SESSION_SECRET",
  "STALWART_SERVICE_TOKEN",
  "OIDC_CLIENT_SECRET",
] as const;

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
    OIDC_CLIENT_SECRET: z.string().min(1).optional(),
    EGRESS_ALLOWED_HOSTS: hostList.default(() => ["mail.cosmohpi.com"]),
    OIDC_ISSUER: z.url().default("https://mail.cosmohpi.com"),
    OIDC_CLIENT_ID: z.string().min(1).default("crm"),
    // Scopes requested at login. Stalwart does not advertise "email" in
    // scopes_supported, and the email claim is not needed (sub is the anchor).
    OIDC_SCOPE: z
      .string()
      .default("openid")
      .refine(
        (scope) => scope.trim().split(/\s+/).includes("openid"),
        "must include the openid scope",
      ),
    OIDC_REDIRECT_URI: z.url().optional(),
    // Exact `sub` claim of the admin account at Stalwart. Required (fail
    // closed) outside tests. To get it: set any placeholder, sign in once, and
    // read the `sub` logged on the refused login (info level, "login refused").
    // Then set that exact value here; see docs/OPERATIONS.md.
    OIDC_ADMIN_SUB: z.string().min(1).optional(),
    OIDC_ADMIN_EMAIL: z.string().min(3).default("admin@cosmohpi.com"),
    // Folder of the uploaded files (kept 0700, files 0600).
    ATTACHMENTS_DIR: z.string().min(1).default("/data/attachments"),
    ATTACHMENTS_MAX_BYTES: z.coerce
      .number()
      .int()
      .min(1)
      .default(25 * 1024 * 1024),
    ...backupEnvShape,
    SESSION_IDLE_MINUTES: z.coerce.number().int().min(1).default(30),
    // Absolute session lifetime, whatever the activity.
    SESSION_MAX_HOURS: z.coerce.number().int().min(1).default(12),
    // Number of trusted proxy hops in front of the server (0 = none). The
    // client address is then read that many entries from the right of
    // X-Forwarded-For. Never a boolean: "true" would trust a forged header.
    // Default: 1 in production (one reverse proxy), 0 otherwise.
    TRUST_PROXY: z
      .string()
      .regex(/^\d{1,2}$/, "must be a number of trusted proxy hops (0, 1, 2...)")
      .optional(),
  })
  .superRefine((env, ctx) => {
    if (!env.OIDC_ADMIN_SUB && env.NODE_ENV !== "test") {
      ctx.addIssue({
        code: "custom",
        path: ["OIDC_ADMIN_SUB"],
        message: "is required (the admin account's exact `sub` at Stalwart)",
      });
    }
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
    for (const key of [
      "OIDC_ISSUER",
      "OIDC_REDIRECT_URI",
      "STALWART_URL",
    ] as const) {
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
  oidcClientSecret?: string;
  egressAllowedHosts: string[];
  oidc: {
    issuer: string;
    clientId: string;
    /** Space-separated scopes requested at login; always includes openid. */
    scope: string;
    /** Optional: the flow is public (PKCE only) without it. */
    clientSecret?: string;
    /** Unset means login is not configured and answers 503. */
    redirectUri?: string;
    /** Unset only in tests: then no identity is ever accepted. */
    adminSub?: string;
    adminEmail: string;
  };
  sessionIdleMs: number;
  sessionMaxMs: number;
  backup: BackupSettings;
  attachments: { dir: string; maxBytes: number };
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
  const secretByKey: Record<
    (typeof SECRET_ENV_KEYS)[number],
    string | undefined
  > = {
    SESSION_SECRET: secret.value,
    STALWART_SERVICE_TOKEN: e.STALWART_SERVICE_TOKEN,
    OIDC_CLIENT_SECRET: e.OIDC_CLIENT_SECRET,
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
    oidcClientSecret: e.OIDC_CLIENT_SECRET,
    egressAllowedHosts: e.EGRESS_ALLOWED_HOSTS,
    oidc: {
      issuer: e.OIDC_ISSUER.replace(/\/+$/, ""),
      clientId: e.OIDC_CLIENT_ID,
      scope: e.OIDC_SCOPE.trim(),
      clientSecret: e.OIDC_CLIENT_SECRET,
      redirectUri: e.OIDC_REDIRECT_URI,
      adminSub: e.OIDC_ADMIN_SUB,
      adminEmail: e.OIDC_ADMIN_EMAIL.toLowerCase(),
    },
    backup: toBackupSettings(e, e.DATABASE_PATH),
    attachments: { dir: e.ATTACHMENTS_DIR, maxBytes: e.ATTACHMENTS_MAX_BYTES },
    sessionIdleMs: e.SESSION_IDLE_MINUTES * 60_000,
    sessionMaxMs: e.SESSION_MAX_HOURS * 3_600_000,
    trustProxy: Number(e.TRUST_PROXY ?? (e.NODE_ENV === "production" ? 1 : 0)),
    secretValues: SECRET_ENV_KEYS.map((key) => secretByKey[key]).filter(
      (value): value is string => typeof value === "string",
    ),
  };
}
