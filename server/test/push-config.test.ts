import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "../src/config.ts";
import { createMaskingStream } from "../src/logging.ts";
import { SESSION_SECRET } from "./helpers.ts";

const b64 = (bytes: Buffer) => bytes.toString("base64url");
const publicKey = b64(Buffer.concat([Buffer.from([4]), randomBytes(64)]));
const privateKey = b64(randomBytes(32));
const base = { DATABASE_PATH: "/tmp/x.db", SESSION_SECRET };
const vapid = {
  VAPID_PUBLIC_KEY: publicKey,
  VAPID_PRIVATE_KEY: privateKey,
  VAPID_SUBJECT: "mailto:ops@example.test",
};

describe("push config", () => {
  it("disables Web Push when the VAPID variables are unset", () => {
    expect(loadConfig(base).push).toBeNull();
  });

  it("disables Web Push when only some VAPID variables are set", () => {
    expect(
      loadConfig({ ...base, VAPID_PUBLIC_KEY: publicKey }).push,
    ).toBeNull();
  });

  it("enables Web Push with a valid key pair and subject", () => {
    expect(loadConfig({ ...base, ...vapid }).push).toEqual({
      publicKey,
      privateKey,
      subject: "mailto:ops@example.test",
    });
  });

  it("fails fast on a malformed key without echoing its value", () => {
    const attempt = () =>
      loadConfig({ ...base, ...vapid, VAPID_PRIVATE_KEY: "not-32-bytes" });
    expect(attempt).toThrow(ConfigError);
    expect(attempt).toThrow(/VAPID_PRIVATE_KEY/);
    expect(attempt).not.toThrow(/not-32-bytes/);
    expect(() =>
      loadConfig({ ...base, ...vapid, VAPID_PUBLIC_KEY: privateKey }),
    ).toThrow(/VAPID_PUBLIC_KEY/);
  });

  it("rejects a 65-byte public key that is not an uncompressed P-256 point", () => {
    const compressed = b64(Buffer.concat([Buffer.from([2]), randomBytes(64)]));
    expect(() =>
      loadConfig({ ...base, ...vapid, VAPID_PUBLIC_KEY: compressed }),
    ).toThrow(/VAPID_PUBLIC_KEY/);
  });

  it("rejects a subject that is neither mailto: nor https:", () => {
    expect(() =>
      loadConfig({ ...base, ...vapid, VAPID_SUBJECT: "ops@example.test" }),
    ).toThrow(/VAPID_SUBJECT/);
  });

  it("masks the private key in log output", () => {
    const config = loadConfig({ ...base, ...vapid });
    const lines: string[] = [];
    const stream = createMaskingStream(config.secretValues, (l) =>
      lines.push(l),
    );
    stream.write(JSON.stringify({ msg: `key ${privateKey}` }));
    expect(lines.join("")).not.toContain(privateKey);
  });
});
