import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const path = ".github/workflows/heavy.yml";
const workflow = readFileSync(path, "utf8");

// Comments are documentation; the checks below read the active lines only.
const lines = workflow
  .split("\n")
  .filter((line) => !line.trimStart().startsWith("#"));
const active = lines.join("\n");

const indentOf = (line: string) => line.length - line.trimStart().length;

// The lines nested under a top-level key, up to the next top-level key.
function block(key: string): string[] {
  const start = lines.findIndex((line) => line === `${key}:`);
  expect(start, `top-level key ${key}`).toBeGreaterThanOrEqual(0);
  const body: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.trim() !== "" && indentOf(line) === 0) {
      break;
    }
    if (line.trim() !== "") {
      body.push(line);
    }
  }
  return body;
}

// Each job of the `jobs:` block with its own lines.
function jobs(): { name: string; body: string }[] {
  const out: { name: string; lines: string[] }[] = [];
  for (const line of block("jobs")) {
    const header =
      indentOf(line) === 2 ? /^\s{2}([\w-]+):\s*$/.exec(line) : null;
    if (header) {
      out.push({ name: header[1], lines: [] });
    } else if (out.length > 0) {
      out[out.length - 1].lines.push(line);
    }
  }
  return out.map((job) => ({ name: job.name, body: job.lines.join("\n") }));
}

describe("GitHub heavy lane workflow", () => {
  it("replaces the check workflow: heavy.yml is the only workflow file", () => {
    expect(existsSync(".github/workflows/check.yml")).toBe(false);
    expect(existsSync(path)).toBe(true);
  });

  it("starts on manual dispatch only", () => {
    const triggers = block("on").filter((line) => indentOf(line) === 2);
    expect(triggers.map((line) => line.trim())).toEqual(["workflow_dispatch:"]);
    expect(active).not.toMatch(/pull_request_target|workflow_run|\bschedule:/);
  });

  it("offers the zone input with docker, e2e and all", () => {
    const dispatch = block("on").join("\n");
    expect(dispatch).toMatch(/^\s{6}zone:/m);
    for (const option of ["docker", "e2e", "all"]) {
      expect(dispatch).toMatch(new RegExp(`^\\s+- ${option}\\s*$`, "m"));
    }
  });

  it("gates each job on the zone input", () => {
    const byName = Object.fromEntries(jobs().map((j) => [j.name, j.body]));
    expect(Object.keys(byName).sort()).toEqual(["docker", "e2e"]);
    expect(byName.docker).toContain(
      "if: inputs.zone == 'docker' || inputs.zone == 'all'",
    );
    expect(byName.e2e).toContain(
      "if: inputs.zone == 'e2e' || inputs.zone == 'all'",
    );
  });

  it("never reads the zone input inside a shell command", () => {
    const runLines = lines.filter((line) => /\binputs\./.test(line));
    for (const line of runLines) {
      expect(line.trim().startsWith("if:")).toBe(true);
    }
  });

  it("grants read-only permissions at the top level only", () => {
    expect(block("permissions").map((l) => l.trim())).toEqual([
      "contents: read",
    ]);
    expect(active).not.toMatch(/write-all|id-token|secrets:\s*inherit/);
  });

  it("limits every job to 30 minutes on a GitHub-hosted runner", () => {
    for (const job of jobs()) {
      const timeout = /^\s{4}timeout-minutes:\s*(\d+)\s*$/m.exec(job.body);
      expect(timeout, `job ${job.name}`).not.toBeNull();
      expect(Number(timeout?.[1])).toBeLessThanOrEqual(30);
      expect(job.body).toMatch(/^\s{4}runs-on:\s*ubuntu-latest\s*$/m);
    }
  });

  it("groups runs per ref and cancels the superseded one", () => {
    const concurrency = block("concurrency").join("\n");
    expect(concurrency).toContain("${{ github.ref }}");
    expect(concurrency).toMatch(/cancel-in-progress:\s*true/);
  });

  it("pins every action by a full commit SHA", () => {
    const uses = lines
      .map((line) => /^\s*-?\s*uses:\s*(\S+)/.exec(line)?.[1])
      .filter((value): value is string => value !== undefined);
    expect(uses.length).toBeGreaterThan(0);
    for (const value of uses) {
      expect(value).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/);
    }
  });

  it("carries no secret-looking value and no repository secret", () => {
    expect(workflow).not.toMatch(/\$\{\{\s*secrets\./);
    const patterns = [
      /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
      /\bgh[pousr]_[A-Za-z0-9]{20,}/,
      /\bAKIA[0-9A-Z]{16}\b/,
      /\b(password|passwd|secret|token|api[_-]?key)\s*[:=]\s*["']?[A-Za-z0-9-]{16,}/i,
    ];
    for (const pattern of patterns) {
      expect(active).not.toMatch(pattern);
    }
  });
});
