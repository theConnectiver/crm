import { createECDH, generateKeyPairSync, randomBytes } from "node:crypto";
import {
  chmodSync,
  linkSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

/** File name, next to the database, that holds the generated VAPID pair. */
export const VAPID_KEYS_FILE = "vapid-keys.json";

/** Where the VAPID pair came from. Never the values themselves. */
export type VapidKeysSource = "env" | "file" | "generated";

export type ResolvedVapidKeys = {
  /** base64url, 65 bytes, uncompressed P-256 point. */
  publicKey: string;
  /** base64url, 32 bytes, P-256 scalar. */
  privateKey: string;
  source: VapidKeysSource;
  /** Path of the key file; unset when both variables are given. */
  path?: string;
};

/** Refusal to start. Messages name variables and files, never key values. */
export class VapidKeysError extends Error {}

type VapidEnv = {
  VAPID_PUBLIC_KEY?: string | undefined;
  VAPID_PRIVATE_KEY?: string | undefined;
};

/**
 * Resolve the VAPID key pair: both variables win; otherwise the key file next
 * to the database is read, or created on first start (fresh P-256 pair,
 * base64url JSON, mode 0600). Values are never logged or put in errors.
 */
export function resolveVapidKeys(
  env: VapidEnv,
  databasePath: string,
  /** Test seam: runs after the temporary file is written, before it is linked. */
  beforeLink?: () => void,
): ResolvedVapidKeys {
  const publicKey = env.VAPID_PUBLIC_KEY;
  const privateKey = env.VAPID_PRIVATE_KEY;
  if (publicKey && privateKey) return { publicKey, privateKey, source: "env" };
  if (publicKey || privateKey) {
    const missing = publicKey ? "VAPID_PRIVATE_KEY" : "VAPID_PUBLIC_KEY";
    throw new VapidKeysError(
      `${missing} is missing: set both VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY, or neither to use a generated key file`,
    );
  }

  const path = join(dirname(databasePath), VAPID_KEYS_FILE);
  const existing = readKeyFile(path);
  if (existing) return { ...existing, source: "file", path };

  const created = generatePair();
  if (writeKeyFileExclusive(path, created, beforeLink))
    return { ...created, source: "generated", path };
  // Another process created the file first: use its pair.
  const winner = readKeyFile(path);
  if (!winner)
    throw new VapidKeysError(
      `cannot read the Web Push key file ${path} (ENOENT)`,
    );
  return { ...winner, source: "file", path };
}

type Pair = { publicKey: string; privateKey: string };

function generatePair(): Pair {
  const { privateKey } = generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  });
  const jwk = privateKey.export({ format: "jwk" });
  const priv = Buffer.from(jwk.d!, "base64url");
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(priv);
  return {
    publicKey: ecdh.getPublicKey().toString("base64url"),
    privateKey: priv.toString("base64url"),
  };
}

function readKeyFile(path: string): Pair | undefined {
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (error) {
    if (errorCode(error) === "ENOENT") return undefined;
    throw new VapidKeysError(
      `cannot read the Web Push key file ${path} (${errorCode(error)})`,
    );
  }
  const pair = parsePair(raw);
  if (!pair) {
    throw new VapidKeysError(
      `the Web Push key file ${path} is corrupt: it must hold a JSON object with a matching P-256 publicKey and privateKey. ` +
        `Fix it, or delete it to generate a new pair (existing push subscriptions then stop working), or set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY`,
    );
  }
  return pair;
}

/** Undefined unless the pair is well formed and the private key derives the public one. */
function parsePair(raw: string): Pair | undefined {
  try {
    const data: unknown = JSON.parse(raw);
    if (typeof data !== "object" || data === null) return undefined;
    const { publicKey, privateKey } = data as Record<string, unknown>;
    if (typeof publicKey !== "string" || typeof privateKey !== "string")
      return undefined;
    const pub = Buffer.from(publicKey, "base64url");
    const priv = Buffer.from(privateKey, "base64url");
    if (pub.length !== 65 || pub[0] !== 0x04 || priv.length !== 32)
      return undefined;
    const ecdh = createECDH("prime256v1");
    ecdh.setPrivateKey(priv);
    if (!ecdh.getPublicKey().equals(pub)) return undefined;
    return { publicKey, privateKey };
  } catch {
    return undefined;
  }
}

/**
 * Write a private temporary file, then hard-link it to the target: the link
 * fails with EEXIST if another process won the race, and the target never
 * appears half-written. Returns true when this process created the file.
 */
function writeKeyFileExclusive(
  path: string,
  pair: Pair,
  beforeLink?: () => void,
): boolean {
  const tmp = `${path}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    writeFileSync(tmp, `${JSON.stringify(pair)}\n`, {
      flag: "wx",
      mode: 0o600,
    });
    chmodSync(tmp, 0o600);
    beforeLink?.();
    linkSync(tmp, path);
    return true;
  } catch (error) {
    if (errorCode(error) === "EEXIST") return false;
    throw new VapidKeysError(
      `cannot create the Web Push key file ${path} (${errorCode(error)})`,
    );
  } finally {
    rmSync(tmp, { force: true });
  }
}

function errorCode(error: unknown): string {
  return error instanceof Error && "code" in error
    ? String(error.code)
    : "unknown error";
}
