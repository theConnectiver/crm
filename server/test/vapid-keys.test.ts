import { createECDH } from "node:crypto";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "../src/config.ts";
import { resolveVapidKeys } from "../src/push/vapidKeys.ts";
import { SESSION_SECRET, tempDir } from "./helpers.ts";

const envFor = (dir: string, extra: Record<string, string> = {}) => ({
  NODE_ENV: "test",
  DATABASE_PATH: join(dir, "crm.db"),
  SESSION_SECRET,
  ...extra,
});

describe("VAPID keys: file fallback", () => {
  it("creates a 0600 file with a valid P-256 pair on first resolve", () => {
    const dir = tempDir();
    const keys = resolveVapidKeys({}, join(dir, "crm.db"));
    const path = join(dir, "vapid-keys.json");

    const pub = Buffer.from(keys.publicKey, "base64url");
    const priv = Buffer.from(keys.privateKey, "base64url");
    const ecdh = createECDH("prime256v1");
    ecdh.setPrivateKey(priv);
    expect(keys.source).toBe("generated");
    expect(keys.path).toBe(path);
    expect(pub.length).toBe(65);
    expect(pub[0]).toBe(0x04);
    expect(priv.length).toBe(32);
    expect(ecdh.getPublicKey().equals(pub)).toBe(true);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(readdirSync(dir).filter((f) => f.endsWith(".tmp"))).toEqual([]);
  });

  it("reuses the stored pair unchanged on the next resolve", () => {
    const dir = tempDir();
    const first = resolveVapidKeys({}, join(dir, "crm.db"));
    const before = readFileSync(join(dir, "vapid-keys.json"), "utf8");
    const second = resolveVapidKeys({}, join(dir, "crm.db"));

    expect(second.source).toBe("file");
    expect(second.publicKey).toBe(first.publicKey);
    expect(second.privateKey).toBe(first.privateKey);
    expect(readFileSync(join(dir, "vapid-keys.json"), "utf8")).toBe(before);
  });

  it("keeps one file and returns the same pair when another process wins the race", () => {
    const dir = tempDir();
    const dbPath = join(dir, "crm.db");
    const path = join(dir, "vapid-keys.json");
    let winner: ReturnType<typeof resolveVapidKeys> | undefined;

    const loser = resolveVapidKeys({}, dbPath, () => {
      winner = resolveVapidKeys({}, dbPath);
    });

    expect(winner?.source).toBe("generated");
    expect(loser.source).toBe("file");
    expect(loser.publicKey).toBe(winner?.publicKey);
    expect(loser.privateKey).toBe(winner?.privateKey);
    expect(readdirSync(dir).sort()).toEqual(["vapid-keys.json"]);
    expect(statSync(path).mode & 0o777).toBe(0o600);
  });

  it("prefers the environment pair and writes no file", () => {
    const dir = tempDir();
    const keys = resolveVapidKeys(
      { VAPID_PUBLIC_KEY: "pub", VAPID_PRIVATE_KEY: "priv" },
      join(dir, "crm.db"),
    );

    expect(keys).toEqual({
      publicKey: "pub",
      privateKey: "priv",
      source: "env",
    });
    expect(readdirSync(dir)).toEqual([]);
  });

  it("throws naming the missing variable when only one is set", () => {
    const dir = tempDir();
    expect(() =>
      resolveVapidKeys({ VAPID_PUBLIC_KEY: "x" }, join(dir, "crm.db")),
    ).toThrow(/VAPID_PRIVATE_KEY/);
    expect(() =>
      resolveVapidKeys({ VAPID_PRIVATE_KEY: "x" }, join(dir, "crm.db")),
    ).toThrow(/VAPID_PUBLIC_KEY/);
  });

  it("throws naming the file when it is not JSON", () => {
    const dir = tempDir();
    const path = join(dir, "vapid-keys.json");
    writeFileSync(path, "garbage");
    expect(() => resolveVapidKeys({}, join(dir, "crm.db"))).toThrow(path);
  });

  it("throws naming the file when the private key does not derive the public key", () => {
    const dir = tempDir();
    const path = join(dir, "vapid-keys.json");
    const a = resolveVapidKeys({}, join(dir, "crm.db"));
    const other = tempDir();
    const b = resolveVapidKeys({}, join(other, "crm.db"));
    writeFileSync(
      path,
      JSON.stringify({ publicKey: a.publicKey, privateKey: b.privateKey }),
    );

    expect(() => resolveVapidKeys({}, join(dir, "crm.db"))).toThrow(path);
  });
});

describe("push config defaults", () => {
  it("defaults the subject to mailto: plus the super admin email", () => {
    const config = loadConfig(envFor(tempDir()));
    expect(config.push.subject).toBe("mailto:admin@cosmohpi.com");

    const custom = loadConfig(
      envFor(tempDir(), { SUPER_ADMIN_EMAIL: "boss@example.test" }),
    );
    expect(custom.push.subject).toBe("mailto:boss@example.test");
  });

  it("keeps an explicit subject", () => {
    const config = loadConfig(
      envFor(tempDir(), { VAPID_SUBJECT: "https://example.test/contact" }),
    );
    expect(config.push.subject).toBe("https://example.test/contact");
  });

  it("reports a corrupt key file as a configuration error", () => {
    const dir = tempDir();
    writeFileSync(join(dir, "vapid-keys.json"), "{}");
    expect(() => loadConfig(envFor(dir))).toThrow(ConfigError);
  });

  it("keeps the generated private key out of masked log output and errors", () => {
    const config = loadConfig(envFor(tempDir()));
    expect(config.secretValues).toContain(config.push.privateKey);
    const dir = tempDir();
    writeFileSync(join(dir, "vapid-keys.json"), "{}");
    try {
      loadConfig(envFor(dir));
    } catch (error) {
      expect(String(error)).not.toContain(config.push.privateKey);
    }
  });
});
