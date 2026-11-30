import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const config = readFileSync(".circleci/config.yml", "utf8");

// Comments are documentation; the checks below read the active lines only.
const active = config
  .split("\n")
  .filter((line) => !line.trimStart().startsWith("#"))
  .join("\n");

const imageLines = active
  .split("\n")
  .filter((line) => /^\s*-?\s*image:/.test(line));

describe("CircleCI light lane configuration", () => {
  it("declares at least one image", () => {
    expect(imageLines.length).toBeGreaterThan(0);
  });

  it("pins every image by sha256 digest", () => {
    for (const line of imageLines) {
      expect(line).toMatch(/@sha256:[0-9a-f]{64}\s*$/);
    }
  });

  it("uses the Node version of .nvmrc in its image tag", () => {
    const nvmrc = readFileSync(".nvmrc", "utf8").trim().replace(/^v/, "");
    for (const line of imageLines) {
      expect(line).toContain(`:${nvmrc}@`);
    }
  });

  it("has no orbs key", () => {
    expect(active).not.toMatch(/^\s*orbs\s*:/m);
  });

  it("has no secret-looking value", () => {
    const patterns = [
      /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
      /\bgh[pousr]_[A-Za-z0-9]{20,}/,
      /\bCCIPAT_[A-Za-z0-9_]{10,}/,
      /\bAKIA[0-9A-Z]{16}\b/,
      /\bxox[abprs]-[A-Za-z0-9-]{10,}/,
      /\bsk-[A-Za-z0-9]{20,}/,
      /\b(password|passwd|secret|token|api[_-]?key)\s*[:=]\s*["']?[^\s"'$<{]{8,}/i,
    ];
    for (const pattern of patterns) {
      expect(config).not.toMatch(pattern);
    }
  });

  it("runs lint, typecheck, unit projects, build and the server checks", () => {
    for (const command of [
      "npm run lint",
      "npm run typecheck",
      "--project app",
      "--project claude",
      "--project scripts",
      "npm run build",
      "npm test",
    ]) {
      expect(active).toContain(command);
    }
  });

  it("keys the caches on the lockfiles", () => {
    expect(active).toContain('checksum "package-lock.json"');
    expect(active).toContain('checksum "server/package-lock.json"');
  });
});
