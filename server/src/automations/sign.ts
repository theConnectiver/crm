import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
} from "node:crypto";

export const SIGNATURE_HEADER = "x-cosmo-signature";
export const TIMESTAMP_HEADER = "x-cosmo-timestamp";

export const newSecret = (): string =>
  `whsec_${randomBytes(32).toString("base64url")}`;

/** HMAC-SHA256 over `<timestamp>.<body>`, hex, prefixed with the scheme version. */
export const sign = (secret: string, timestamp: string, body: string): string =>
  `v1=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`;

const key = (secret: string): Buffer =>
  Buffer.from(hkdfSync("sha256", secret, "automations", "webhook-secret", 32));

export function seal(secret: string, value: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(secret), iv);
  const body = Buffer.concat([c.update(value, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64url");
}

export function open(secret: string, token: string): string | null {
  try {
    const raw = Buffer.from(token, "base64url");
    if (raw.length <= 28) return null;
    const d = createDecipheriv("aes-256-gcm", key(secret), raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString(
      "utf8",
    );
  } catch {
    return null;
  }
}
