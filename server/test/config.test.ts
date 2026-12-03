import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "../src/config.ts";
import { join } from "node:path";
import { SESSION_SECRET, tempDir } from "./helpers.ts";

describe("config", () => {
  it("throws a ConfigError naming each missing required variable", () => {
    expect(() => loadConfig({})).toThrow(ConfigError);
    expect(() => loadConfig({})).toThrow(/DATABASE_PATH/);
  });

  it("rejects a short session secret without echoing its value", () => {
    const attempt = () =>
      loadConfig({
        DATABASE_PATH: join(tempDir(), "crm.db"),
        SESSION_SECRET: "tooshort",
      });
    expect(attempt).toThrow(/SESSION_SECRET/);
    expect(attempt).not.toThrow(/tooshort/);
  });

  it("defaults the egress allowlist to the Stalwart host only", () => {
    const config = loadConfig({
      DATABASE_PATH: join(tempDir(), "crm.db"),
      SESSION_SECRET,
    });
    expect(config.egressAllowedHosts).toEqual(["mail.cosmohpi.com"]);
  });

  it("defaults STALWART_URL to the Stalwart host and requires https outside tests", () => {
    const env = {
      DATABASE_PATH: join(tempDir(), "crm.db"),
      SESSION_SECRET,
    };
    expect(loadConfig(env).stalwartUrl).toBe("https://mail.cosmohpi.com");
    expect(
      loadConfig({ ...env, STALWART_URL: "https://mail.example/" }).stalwartUrl,
    ).toBe("https://mail.example");
    expect(() =>
      loadConfig({ ...env, STALWART_URL: "http://mail.example" }),
    ).toThrow(/STALWART_URL/);
  });

  it("rejects an allowlist entry that carries a scheme", () => {
    expect(() =>
      loadConfig({
        DATABASE_PATH: join(tempDir(), "crm.db"),
        SESSION_SECRET,
        EGRESS_ALLOWED_HOSTS: "https://mail.cosmohpi.com",
      }),
    ).toThrow(/EGRESS_ALLOWED_HOSTS/);
  });

  it("collects configured secret values for log masking", () => {
    const config = loadConfig({
      DATABASE_PATH: join(tempDir(), "crm.db"),
      SESSION_SECRET,
      STALWART_SERVICE_TOKEN: "tok-123",
    });
    expect(config.secretValues).toEqual([
      SESSION_SECRET,
      "tok-123",
      config.push.privateKey,
    ]);
  });

  it("makes the server process exit non-zero when a required variable is missing", () => {
    const run = spawnSync(process.execPath, ["src/index.ts"], {
      env: { PATH: process.env.PATH ?? "" },
      encoding: "utf8",
      timeout: 15000,
    });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain("DATABASE_PATH");
  });
});

describe("config: login", () => {
  const base = {
    get DATABASE_PATH() {
      return join(tempDir(), "crm.db");
    },
    SESSION_SECRET,
  };

  it("defaults the idle timeout to 30 days", () => {
    expect(loadConfig(base).sessionIdleMs).toBe(43200 * 60_000);
  });

  it("defaults the absolute session lifetime to 90 days", () => {
    expect(loadConfig(base).sessionMaxMs).toBe(2160 * 3_600_000);
  });
});

describe("config: Stalwart administration client", () => {
  const base = {
    get DATABASE_PATH() {
      return join(tempDir(), "crm.db");
    },
    SESSION_SECRET: "s3cret-session-value-0123456789abcdef",
    NODE_ENV: "test",
  };
  const KEY = "admin-key-0123456789-abcdef";

  it("is unset by default", () => {
    expect(loadConfig(base).stalwartAdmin).toBeUndefined();
  });

  it("accepts an internal address and keeps the key out of secretValues", () => {
    const config = loadConfig({
      ...base,
      STALWART_INTERNAL_URL: "http://172.30.251.10:8080/",
      STALWART_ADMIN_KEY: KEY,
    });

    expect(config.stalwartAdmin?.internalUrl).toBe("http://172.30.251.10:8080");
    expect(config.secretValues).not.toContain(KEY);
  });

  it("requires the URL and the key together, and never echoes the key", () => {
    const urlOnly = () =>
      loadConfig({ ...base, STALWART_INTERNAL_URL: "http://stalwart:8080" });
    const keyOnly = () => loadConfig({ ...base, STALWART_ADMIN_KEY: KEY });

    expect(urlOnly).toThrow(/STALWART_ADMIN_KEY/);
    expect(keyOnly).toThrow(/STALWART_INTERNAL_URL/);
    expect(keyOnly).not.toThrow(new RegExp(KEY));
  });

  it("refuses a short key", () => {
    expect(() =>
      loadConfig({
        ...base,
        STALWART_INTERNAL_URL: "http://stalwart:8080",
        STALWART_ADMIN_KEY: "short",
      }),
    ).toThrow(/STALWART_ADMIN_KEY: must be at least 16/);
  });

  it("refuses a public host name unless STALWART_INTERNAL_ALLOW_PUBLIC_HOSTS lists it", () => {
    const env = {
      ...base,
      STALWART_INTERNAL_URL: "https://mail.cosmohpi.com",
      STALWART_ADMIN_KEY: KEY,
    };

    expect(() => loadConfig(env)).toThrow(/STALWART_INTERNAL_URL: host/);
    expect(
      loadConfig({
        ...env,
        STALWART_INTERNAL_ALLOW_PUBLIC_HOSTS: "mail.cosmohpi.com",
      }).stalwartAdmin?.internalUrl,
    ).toBe("https://mail.cosmohpi.com");
  });
});
