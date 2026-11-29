import {
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "../src/config.ts";
import { tempDir } from "./helpers.ts";

const base = (dir: string) => ({
  NODE_ENV: "test",
  DATABASE_PATH: join(dir, "crm.db"),
  OIDC_ADMIN_SUB: "admin-sub-1",
});

describe("session secret: file fallback", () => {
  it("creates a 0600 hex secret next to the database when SESSION_SECRET is absent", () => {
    const dir = tempDir();
    const config = loadConfig(base(dir));
    const path = join(dir, "session-secret");

    expect(config.sessionSecretSource).toBe("generated");
    expect(config.sessionSecretPath).toBe(path);
    expect(config.sessionSecret).toMatch(/^[0-9a-f]{64}$/);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(readFileSync(path, "utf8").trim()).toBe(config.sessionSecret);
  });

  it("reuses the same secret across restarts", () => {
    const dir = tempDir();
    const first = loadConfig(base(dir));
    const second = loadConfig(base(dir));

    expect(second.sessionSecretSource).toBe("file");
    expect(second.sessionSecret).toBe(first.sessionSecret);
  });

  it("leaves no temporary file behind after creating the secret", () => {
    const dir = tempDir();
    loadConfig(base(dir));
    const leftovers = readdirSync(dir).filter((name) => name.endsWith(".tmp"));
    expect(leftovers).toEqual([]);
  });

  it("refuses to start when the file is too short, naming the file only", () => {
    const dir = tempDir();
    writeFileSync(join(dir, "session-secret"), "tooshort-but-secret-ish\n");
    expect(() => loadConfig(base(dir))).toThrow(ConfigError);
    expect(() => loadConfig(base(dir))).toThrow(/session-secret/);
    expect(() => loadConfig(base(dir))).not.toThrow(/tooshort/);
  });

  it("refuses to start when the file is empty", () => {
    const dir = tempDir();
    writeFileSync(join(dir, "session-secret"), "");
    expect(() => loadConfig(base(dir))).toThrow(/corrupt or too short/);
  });

  it("refuses to start when the file holds several lines", () => {
    const dir = tempDir();
    const long = "a".repeat(40);
    writeFileSync(join(dir, "session-secret"), `${long}\n${long}\n`);
    expect(() => loadConfig(base(dir))).toThrow(/corrupt or too short/);
  });

  it("prefers SESSION_SECRET and never touches the file", () => {
    const dir = tempDir();
    const config = loadConfig({
      ...base(dir),
      SESSION_SECRET: "env-secret-value-0123456789abcdef",
    });

    expect(config.sessionSecretSource).toBe("env");
    expect(config.sessionSecret).toBe("env-secret-value-0123456789abcdef");
    expect(readdirSync(dir)).not.toContain("session-secret");
  });

  it("treats an empty SESSION_SECRET as absent", () => {
    const dir = tempDir();
    const config = loadConfig({ ...base(dir), SESSION_SECRET: "" });
    expect(config.sessionSecretSource).toBe("generated");
  });

  it("rejects a short SESSION_SECRET even when the file exists", () => {
    const dir = tempDir();
    writeFileSync(join(dir, "session-secret"), "x".repeat(40));
    expect(() => loadConfig({ ...base(dir), SESSION_SECRET: "short" })).toThrow(
      /SESSION_SECRET/,
    );
  });

  it("masks the file secret in the log-masking list", () => {
    const dir = tempDir();
    const config = loadConfig(base(dir));
    expect(config.secretValues).toEqual([config.sessionSecret]);
  });

  it("creates the secret in the database folder when it is a sub-folder", () => {
    const dir = tempDir();
    mkdirSync(join(dir, "data"));
    const config = loadConfig({
      ...base(dir),
      DATABASE_PATH: join(dir, "data", "crm.db"),
    });
    expect(config.sessionSecretPath).toBe(join(dir, "data", "session-secret"));
  });
});
