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
    const config = loadConfig({ DATABASE_PATH: "/tmp/x.db", SESSION_SECRET });
    expect(config.egressAllowedHosts).toEqual(["mail.cosmohpi.com"]);
  });

  it("rejects an allowlist entry that carries a scheme", () => {
    expect(() =>
      loadConfig({
        DATABASE_PATH: "/tmp/x.db",
        SESSION_SECRET,
        EGRESS_ALLOWED_HOSTS: "https://mail.cosmohpi.com",
      }),
    ).toThrow(/EGRESS_ALLOWED_HOSTS/);
  });

  it("collects configured secret values for log masking", () => {
    const config = loadConfig({
      DATABASE_PATH: "/tmp/x.db",
      SESSION_SECRET,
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
