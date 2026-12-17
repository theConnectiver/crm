/**
 * Generates the local-only secret files that are never committed:
 * supabase/signing_keys.json, supabase/functions/.env and .env.e2e.
 * Existing files are left untouched. Run: node scripts/localSecrets.ts
 */
import {
  createPrivateKey,
  generateKeyPairSync,
  randomBytes,
  randomUUID,
  sign,
} from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const b64url = (data: Buffer | string) =>
  Buffer.from(data).toString("base64url");

export const generateSigningKey = () => {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = privateKey.export({ format: "jwk" });
  return {
    ...jwk,
    kid: randomUUID(),
    use: "sig",
    key_ops: ["sign", "verify"],
    alg: "ES256",
    ext: true,
  };
};

type SigningKey = ReturnType<typeof generateSigningKey>;

export const signServiceRoleJwt = (key: SigningKey): string => {
  const header = b64url(
    JSON.stringify({ alg: "ES256", kid: key.kid, typ: "JWT" }),
  );
  const payload = b64url(
    JSON.stringify({
      iss: "supabase-demo",
      role: "service_role",
      exp: Math.floor(Date.now() / 1000) + 10 * 365 * 24 * 3600,
    }),
  );
  const signature = sign("sha256", Buffer.from(`${header}.${payload}`), {
    key: createPrivateKey({ key: key as never, format: "jwk" }),
    dsaEncoding: "ieee-p1363",
  });
  return `${header}.${payload}.${b64url(signature)}`;
};

const readEnvValue = (file: string, name: string): string => {
  if (!existsSync(file)) return "";
  const match = new RegExp(`^${name}=(.*)$`, "m").exec(
    readFileSync(file, "utf8"),
  );
  return match?.[1]?.trim() ?? "";
};

export const ensureLocalSecrets = (root: string): string[] => {
  const created: string[] = [];
  const write = (relative: string, content: string) => {
    const file = path.join(root, relative);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content, { mode: 0o600 });
    created.push(relative);
  };
  const keysPath = path.join(root, "supabase/signing_keys.json");
  const publishableKey = readEnvValue(
    path.join(root, ".env.development"),
    "VITE_SB_PUBLISHABLE_KEY",
  );

  let key: SigningKey;
  if (existsSync(keysPath)) {
    key = (JSON.parse(readFileSync(keysPath, "utf8")) as SigningKey[])[0]!;
  } else {
    key = generateSigningKey();
    write("supabase/signing_keys.json", `${JSON.stringify([key], null, 2)}\n`);
  }

  if (!existsSync(path.join(root, "supabase/functions/.env"))) {
    write(
      "supabase/functions/.env",
      [
        "POSTMARK_WEBHOOK_USER=testuser",
        `POSTMARK_WEBHOOK_PASSWORD=${randomBytes(16).toString("hex")}`,
        "VITE_INBOUND_EMAIL=",
        "# 172.18.0.1, 172.19.0.1 and 172.20.0.1 are for local dev only",
        "# 192.168.65.1 is for Docker Desktop on Mac",
        "POSTMARK_WEBHOOK_AUTHORIZED_IPS=3.134.147.250,50.31.156.6,50.31.156.77,18.217.206.57,172.18.0.1,172.19.0.1,192.168.65.1,172.20.0.1",
        "SB_JWT_ISSUER=http://127.0.0.1:54321/auth/v1",
        `SB_PUBLISHABLE_KEY=${publishableKey}`,
        "# Public URL of the CRM app, used by the task-list MCP App",
        "CRM_BASE_URL=http://localhost:5173",
        "",
      ].join("\n"),
    );
  }

  if (!existsSync(path.join(root, ".env.e2e"))) {
    write(
      ".env.e2e",
      [
        "SKIP_PREFLIGHT_CHECK=true",
        "VITE_SUPABASE_URL=http://127.0.0.1:54341",
        `VITE_SB_PUBLISHABLE_KEY=${publishableKey}`,
        "VITE_IS_DEMO=false",
        `SERVICE_ROLE_KEY=${signServiceRoleJwt(key)}`,
        "VITE_ATTACHMENTS_BUCKET=attachments",
        "",
      ].join("\n"),
    );
  }
  return created;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const created = ensureLocalSecrets(root);
  process.stdout.write(
    created.length
      ? `Generated: ${created.join(", ")}\n`
      : "Local secrets present\n",
  );
}
