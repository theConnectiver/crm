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

const indentOf = (line: string) => line.length - line.trimStart().length;

// The jobs listed under `workflows:`, each with the lines nested below its item.
function workflowJobs(lines: string[]): { name: string; body: string[] }[] {
  const start = lines.findIndex((line) => /^workflows:/.test(line));
  const jobsAt = lines.findIndex(
    (line, index) => index > start && /^\s*jobs:\s*$/.test(line),
  );
  const jobsIndent = indentOf(lines[jobsAt]);
  const itemIndent = jobsIndent + 2;
  const jobs: { name: string; body: string[] }[] = [];
  for (const line of lines.slice(jobsAt + 1)) {
    if (line.trim() === "") {
      continue;
    }
    if (indentOf(line) <= jobsIndent) {
      break;
    }
    const item =
      indentOf(line) === itemIndent ? /^\s*- ([\w-]+)/.exec(line) : null;
    if (item) {
      jobs.push({ name: item[1], body: [] });
    } else if (jobs.length > 0) {
      jobs[jobs.length - 1].body.push(line);
    }
  }
  return jobs;
}

// The values of `branches: only:` in a job's filters, in block style.
function branchOnlyValues(body: string[]): string[] {
  const at = body.findIndex((line) => /^\s*only:\s*$/.test(line));
  if (at === -1) {
    return [];
  }
  const onlyIndent = indentOf(body[at]);
  const values: string[] = [];
  for (const line of body.slice(at + 1)) {
    const item = /^\s*- (\S+)\s*$/.exec(line);
    if (!item || indentOf(line) <= onlyIndent) {
      break;
    }
    values.push(item[1]);
  }
  return values;
}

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
      "npx eslint --max-warnings 0",
      "npm run typecheck",
      "--project app",
      "--project claude",
      "--project scripts",
      "npm run build",
    ]) {
      expect(active).toContain(command);
    }
  });

  it("runs vitest related in the root job and in the server job itself", () => {
    const rootJob = active.slice(
      active.indexOf("\n  root:"),
      active.indexOf("\n  server:"),
    );
    const serverJob = active.slice(
      active.indexOf("\n  server:"),
      active.indexOf("\nworkflows:"),
    );
    expect(rootJob).toContain("npx vitest related --run");
    expect(serverJob).toContain("npx vitest related --run");
  });

  it("keys the caches on the lockfiles", () => {
    expect(active).toContain('checksum "package-lock.json"');
    expect(active).toContain('checksum "server/package-lock.json"');
  });

  it("runs both jobs on every branch push, with no branch filter that would hide pull requests", () => {
    const jobs = workflowJobs(active.split("\n"));
    expect(jobs.map((job) => job.name)).toEqual(["root", "server"]);
    for (const job of jobs) {
      expect(branchOnlyValues(job.body), `job ${job.name}`).toEqual([]);
      expect(job.body.join("\n"), `job ${job.name}`).not.toMatch(
        /\b(?:branches|ignore):/,
      );
    }
  });

  it("starts each job with a gate that lets dev and branches with an open pull request through", () => {
    const lines = active.split("\n");
    const gate = active.slice(active.indexOf("trigger-gate:"));
    expect(gate).toContain('"$CIRCLE_BRANCH" != "dev"');
    expect(gate).toContain('-z "$CIRCLE_PULL_REQUEST"');
    expect(gate).toContain("circleci-agent step halt");
    for (const name of ["root", "server"]) {
      const at = lines.findIndex((line) => line === `  ${name}:`);
      const steps = lines.slice(at, at + 6).join("\n");
      // The gate precedes checkout, so a branch without a pull request stays cheap.
      expect(steps, `job ${name}`).toMatch(/- trigger-gate\n\s+- checkout/);
    }
  });

  it("checks that the generated registry.json is up to date in the root job", () => {
    const rootJob = active.slice(
      active.indexOf("\n  root:"),
      active.indexOf("\n  server:"),
    );
    expect(rootJob).toContain(
      "make registry-gen && git diff --exit-code -- registry.json",
    );
  });

  it("scopes every job to the files the push changed (E10, E13)", () => {
    for (const [job, scope] of [
      ["\n  root:", "work root"],
      ["\n  server:", "work server"],
    ]) {
      const start = active.indexOf(job);
      const end = active.indexOf("\nworkflows:");
      const body = active.slice(
        start,
        job === "\n  root:" ? active.indexOf("\n  server:") : end,
      );
      expect(body).toContain("scripts/ci/affected.ts plan");
      expect(body).toContain("<< pipeline.git.base_revision >>");
      expect(body).toContain(
        `affected.ts ${scope} || circleci-agent step halt`,
      );
    }
  });

  it("never runs the whole unit suite", () => {
    // A bare `vitest run` / `vitest --run` (no `related`) is a whole run. Only
    // the two guarded ones are allowed: the provider project and the server
    // suite, both for a change in server/migrations/.
    const wholeRuns = active
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => /\bvitest\s+(?:run\b|--run\b)/.test(line));
    expect(wholeRuns).toEqual([
      "CI=1 npx vitest run --config vitest.config.ts --project provider",
      "npx vitest run",
    ]);
    expect(active).toContain(
      "affected.ts has root.providerAll; then\n            CI=1 npx vitest run",
    );
    expect(active).toContain(
      "affected.ts has server.all --plan ../affected-plan.json; then\n              npx vitest run",
    );
    expect(active).not.toMatch(/^\s*(- run: )?npm test\s*$/m);
  });
});
