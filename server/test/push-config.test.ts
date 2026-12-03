import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "../src/config.ts";
import { createMaskingStream } from "../src/logging.ts";
import { SESSION_SECRET, tempDir } from "./helpers.ts";

const b64 = (bytes: Buffer) => bytes.toString("base64url");
const publicKey = b64(Buffer.concat([Buffer.from([4]), randomBytes(64)]));
const privateKey = b64(randomBytes(32));
const baseEnv = () => ({
  DATABASE_PATH: join(tempDir(), "crm.db"),
  SESSION_SECRET,
});
const vapid = {
  VAPID_PUBLIC_KEY: publicKey,
  VAPID_PRIVATE_KEY: privateKey,
  VAPID_SUBJECT: "mailto:ops@example.test",
};

describe("push config", () => {
  it("generates keys when the VAPID variables are unset (behavior change: push is no longer off)", () => {
    const config = loadConfig(baseEnv());
    expect(config.push.publicKey).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(config.pushKeysSource).toBe("generated");
  });

  it("refuses to start when only some VAPID keys are set", () => {
    expect(() =>
      loadConfig({ ...baseEnv(), VAPID_PUBLIC_KEY: publicKey }),
    ).toThrow(/VAPID_PRIVATE_KEY is missing/);
  });

  it("enables Web Push with a valid key pair and subject", () => {
    expect(loadConfig({ ...baseEnv(), ...vapid }).push).toEqual({
      publicKey,
      privateKey,
      subject: "mailto:ops@example.test",
    });
  });

  it("fails fast on a malformed key without echoing its value", () => {
    const attempt = () =>
      loadConfig({ ...baseEnv(), ...vapid, VAPID_PRIVATE_KEY: "not-32-bytes" });
    expect(attempt).toThrow(ConfigError);
    expect(attempt).toThrow(/VAPID_PRIVATE_KEY/);
    expect(attempt).not.toThrow(/not-32-bytes/);
    expect(() =>
      loadConfig({ ...baseEnv(), ...vapid, VAPID_PUBLIC_KEY: privateKey }),
    ).toThrow(/VAPID_PUBLIC_KEY/);
  });

  it("rejects a 65-byte public key that is not an uncompressed P-256 point", () => {
    const compressed = b64(Buffer.concat([Buffer.from([2]), randomBytes(64)]));
    expect(() =>
      loadConfig({ ...baseEnv(), ...vapid, VAPID_PUBLIC_KEY: compressed }),
    ).toThrow(/VAPID_PUBLIC_KEY/);
  });

  it("rejects a subject that is neither mailto: nor https:", () => {
    expect(() =>
      loadConfig({ ...baseEnv(), ...vapid, VAPID_SUBJECT: "ops@example.test" }),
    ).toThrow(/VAPID_SUBJECT/);
  });

  it("masks the private key in log output", () => {
    const config = loadConfig({ ...baseEnv(), ...vapid });
    const lines: string[] = [];
    const stream = createMaskingStream(config.secretValues, (l) =>
      lines.push(l),
    );
    stream.write(JSON.stringify({ msg: `key ${privateKey}` }));
    expect(lines.join("")).not.toContain(privateKey);
  });
});
