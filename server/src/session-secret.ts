import { randomBytes } from "node:crypto";
import {
  chmodSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

export const SESSION_SECRET_MIN_LENGTH = 32;
/** File name, next to the database, that holds the generated secret. */
export const SESSION_SECRET_FILE = "session-secret";

/** Where the session secret came from. Never the value itself. */
export type SessionSecretSource = "env" | "file" | "generated";

export type ResolvedSessionSecret = {
  value: string;
  source: SessionSecretSource;
  /** Path of the secret file; unset when SESSION_SECRET is given. */
  path?: string;
};

/** Refusal to start. Messages name files and reasons, never the value. */
export class SessionSecretError extends Error {}

/**
 * Resolve the session secret: SESSION_SECRET wins; otherwise the secret file
 * next to the database is read, or created on first start (32 random bytes,
 * hex, mode 0600). The value is never logged or put in an error message.
 */
export function resolveSessionSecret(
  envSecret: string | undefined,
  databasePath: string,
): ResolvedSessionSecret {
  if (envSecret !== undefined) return { value: envSecret, source: "env" };

  const path = join(dirname(databasePath), SESSION_SECRET_FILE);
  const existing = readSecretFile(path);
  if (existing !== undefined) {
    return { value: existing, source: "file", path };
  }

  const created = randomBytes(32).toString("hex");
  writeSecretFileAtomic(path, created);
  return { value: created, source: "generated", path };
}

function readSecretFile(path: string): string | undefined {
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (error) {
    if (errorCode(error) === "ENOENT") return undefined;
    throw new SessionSecretError(
      `cannot read the session secret file ${path} (${errorCode(error)})`,
    );
  }
  const value = raw.trim();
  if (value.length < SESSION_SECRET_MIN_LENGTH || /\s/.test(value)) {
    throw new SessionSecretError(
      `the session secret file ${path} is corrupt or too short: it must hold ` +
        `one line of at least ${SESSION_SECRET_MIN_LENGTH} characters. Fix it, ` +
        `or delete it to generate a new one (existing sessions then end), or set SESSION_SECRET`,
    );
  }
  return value;
}

/** Temporary file created exclusively, then renamed over the target. */
function writeSecretFileAtomic(path: string, secret: string): void {
  const tmp = `${path}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    writeFileSync(tmp, `${secret}\n`, { flag: "wx", mode: 0o600 });
    chmodSync(tmp, 0o600);
    renameSync(tmp, path);
  } catch (error) {
    rmSync(tmp, { force: true });
    throw new SessionSecretError(
      `cannot create the session secret file ${path} (${errorCode(error)})`,
    );
  }
}

function errorCode(error: unknown): string {
  return error instanceof Error && "code" in error
    ? String(error.code)
    : "unknown error";
}
