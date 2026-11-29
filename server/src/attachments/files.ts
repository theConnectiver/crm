import { randomBytes } from "node:crypto";
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  chmodSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { rename, rm } from "node:fs/promises";
import { join } from "node:path";
import type { Readable } from "node:stream";
import { HttpError } from "../errors.ts";

export const FILE_ID = /^[0-9a-f]{32}$/;
const MAX_NAME_LENGTH = 200;

// Types a browser would run if served from our origin: stored as opaque bytes.
const ACTIVE_TYPES =
  /^(text\/html|application\/xhtml|image\/svg|.*\/xml$|.*\+xml$|.*javascript|.*ecmascript)/;
const MIME =
  /^[a-z0-9][a-z0-9!#$&^_.+-]{0,60}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,100}$/;

/** A client-supplied name reduced to a harmless display name. */
export function sanitizeName(raw: string): string {
  const cleaned = raw
    .normalize("NFC")
    // Path parts, control characters (NUL included) and bidi overrides.
    .replace(/[\\/]+/g, "_")
    .replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, "")
    .replace(/^[\s.]+/, "")
    .trim()
    .slice(0, MAX_NAME_LENGTH);
  return cleaned === "" ? "file" : cleaned;
}

/** The declared type if it is well formed and not active content, else opaque bytes. */
export function safeMime(raw: string | undefined): string {
  const mime = (raw ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  return MIME.test(mime) && !ACTIVE_TYPES.test(mime)
    ? mime
    : "application/octet-stream";
}

/** The only way to turn an identifier into a path. */
export function pathOf(dir: string, fileId: string): string {
  if (!FILE_ID.test(fileId)) throw new HttpError(404, "Attachment not found");
  return join(dir, fileId);
}

export function ensureDir(dir: string): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  // `mode` only applies on creation; tighten an existing folder too.
  chmodSync(dir, 0o700);
}

/**
 * Delete the `<id>.part` leftovers of uploads a previous process never
 * finished. Only call it at startup: a live upload in this process still
 * owns its `.part` file. Returns how many were removed.
 */
export function removePartialUploads(dir: string): number {
  if (!existsSync(dir)) return 0;
  let removed = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".part")) continue;
    rmSync(join(dir, entry.name), { force: true });
    removed += 1;
  }
  return removed;
}

/**
 * Stream `source` to a new random file, refusing more than `maxBytes`. The
 * bytes go to `<id>.part` first and are renamed only when complete, so a
 * refused or broken upload leaves nothing behind.
 */
export async function storeStream(
  dir: string,
  source: Readable,
  maxBytes: number,
): Promise<{ fileId: string; size: number }> {
  ensureDir(dir);
  const fileId = randomBytes(16).toString("hex");
  const final = pathOf(dir, fileId);
  const part = `${final}.part`;
  let size = 0;
  const out = createWriteStream(part, { flags: "wx", mode: 0o600 });
  try {
    // Manual copy instead of pipeline(): on overflow the request is only
    // paused, not destroyed, so the 413 can still reach the client.
    await new Promise<void>((resolve, reject) => {
      out.once("error", reject);
      source.once("error", reject);
      source.once("end", () => out.end(() => resolve()));
      source.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > maxBytes) {
          source.pause();
          source.removeAllListeners("data");
          reject(new HttpError(413, `File larger than ${maxBytes} bytes`));
        } else if (!out.write(chunk)) {
          source.pause();
          out.once("drain", () => source.resume());
        }
      });
    });
    await rename(part, final);
  } catch (error) {
    out.destroy();
    await rm(part, { force: true });
    throw error;
  }
  return { fileId, size };
}

export async function removeFile(dir: string, fileId: string): Promise<void> {
  const path = pathOf(dir, fileId);
  if (existsSync(path)) await rm(path, { force: true });
}
