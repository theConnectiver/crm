// Keys for the contact timeline (HUB-6): an AES-256-GCM sealed cursor and an
// HMAC for another user's event ids. Both keys come from the server session
// secret through HKDF with separate labels, so neither value is derivable
// from public data and the two uses never share a key.

import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
} from "node:crypto";

export type TimelineKeys = {
  /** Encrypt and authenticate a cursor payload into a base64url string. */
  seal: (payload: string) => string;
  /** The payload, or null when the token is malformed, truncated or forged. */
  open: (token: string) => string | null;
  /** Stable, unguessable stand-in for an id the caller must not learn. */
  opaque: (key: string) => string;
};

const IV_BYTES = 12;
const TAG_BYTES = 16;

const derive = (secret: string, label: string): Buffer =>
  Buffer.from(
    hkdfSync("sha256", secret, "hub-timeline", `timeline-${label}`, 32),
  );

export function makeTimelineKeys(secret: string): TimelineKeys {
  const cursorKey = derive(secret, "cursor");
  const idKey = derive(secret, "id");
  return {
    seal(payload) {
      const iv = randomBytes(IV_BYTES);
      const cipher = createCipheriv("aes-256-gcm", cursorKey, iv);
      const body = Buffer.concat([
        cipher.update(payload, "utf8"),
        cipher.final(),
      ]);
      return Buffer.concat([iv, cipher.getAuthTag(), body]).toString(
        "base64url",
      );
    },
    open(token) {
      try {
        const raw = Buffer.from(token, "base64url");
        if (raw.length <= IV_BYTES + TAG_BYTES) return null;
        const decipher = createDecipheriv(
          "aes-256-gcm",
          cursorKey,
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
    },
    opaque: (key) =>
      createHmac("sha256", idKey).update(key).digest("hex").slice(0, 16),
  };
}
