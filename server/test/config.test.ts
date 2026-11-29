import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "../src/config.ts";
import { SESSION_SECRET } from "./helpers.ts";

describe("config", () => {
  it("throws a ConfigError naming each missing required variable", () => {
    expect(() => loadConfig({})).toThrow(ConfigError);
    expect(() => loadConfig({})).toThrow(/DATABASE_PATH/);
    expect(() => loadConfig({})).toThrow(/SESSION_SECRET/);
  });

  it("rejects a short session secret without echoing its value", () => {
    const attempt = () =>
      loadConfig({ DATABASE_PATH: "/tmp/x.db", SESSION_SECRET: "tooshort" });
    expect(attempt).toThrow(/SESSION_SECRET/);
    expect(attempt).not.toThrow(/tooshort/);
  });

  it("defaults the egress allowlist to the Stalwart host only", () => {
    const config = loadConfig({
      DATABASE_PATH: "/tmp/x.db",
      SESSION_SECRET,
      OIDC_ADMIN_SUB: "admin-sub-1",
    });
    expect(config.egressAllowedHosts).toEqual(["mail.cosmohpi.com"]);
  });

  it("defaults STALWART_URL to the Stalwart host and requires https outside tests", () => {
    const env = {
      DATABASE_PATH: "/tmp/x.db",
      SESSION_SECRET,
      OIDC_ADMIN_SUB: "admin-sub-1",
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
        DATABASE_PATH: "/tmp/x.db",
        SESSION_SECRET,
        OIDC_ADMIN_SUB: "admin-sub-1",
        EGRESS_ALLOWED_HOSTS: "https://mail.cosmohpi.com",
      }),
    ).toThrow(/EGRESS_ALLOWED_HOSTS/);
  });

  it("collects configured secret values for log masking", () => {
    const config = loadConfig({
      DATABASE_PATH: "/tmp/x.db",
      SESSION_SECRET,
      OIDC_ADMIN_SUB: "admin-sub-1",
      STALWART_SERVICE_TOKEN: "tok-123",
    });
    expect(config.secretValues).toEqual([SESSION_SECRET, "tok-123"]);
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
    DATABASE_PATH: "/tmp/x.db",
    SESSION_SECRET,
    OIDC_ADMIN_SUB: "admin-sub-1",
  };

  it("defaults to the Stalwart issuer and the admin account", () => {
    const { oidc, sessionIdleMs } = loadConfig(base);
    expect(oidc.issuer).toBe("https://mail.cosmohpi.com");
    expect(oidc.adminEmail).toBe("admin@cosmohpi.com");
    expect(sessionIdleMs).toBe(30 * 60_000);
  });

  it("refuses to start in production without OIDC_ADMIN_SUB", () => {
    const { OIDC_ADMIN_SUB: _omit, ...without } = base;
    expect(() => loadConfig(without)).toThrow(/OIDC_ADMIN_SUB/);
    expect(
      loadConfig({ ...without, NODE_ENV: "test" }).oidc.adminSub,
    ).toBeUndefined();
  });

  it("defaults the absolute session lifetime to 12 hours", () => {
    expect(loadConfig(base).sessionMaxMs).toBe(12 * 3_600_000);
  });

  it("refuses a plain http issuer outside tests", () => {
    expect(() =>
      loadConfig({ ...base, OIDC_ISSUER: "http://mail.example" }),
    ).toThrow(/OIDC_ISSUER: must use https/);
  });
});

describe("config: OIDC scope", () => {
  const base = {
    DATABASE_PATH: "/tmp/x.db",
    SESSION_SECRET: "s3cret-session-value-0123456789abcdef",
    OIDC_ADMIN_SUB: "admin-sub-1",
    NODE_ENV: "test",
  };

  it("defaults the requested scope to openid", () => {
    expect(loadConfig(base).oidc.scope).toBe("openid");
  });

  it("refuses a scope that does not include openid", () => {
    expect(() => loadConfig({ ...base, OIDC_SCOPE: "email profile" })).toThrow(
      /OIDC_SCOPE: must include the openid scope/,
    );
  });
});
