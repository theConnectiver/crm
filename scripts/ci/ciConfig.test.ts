import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const config = readFileSync(".circleci/config.yml", "utf8");

// Comments are documentation; the checks below read the active lines only.
const active = config
  .split("\n")
  .filter((line) => !line.trimStart().startsWith("#"))
  .join("\n");

const imageLines = active
  .split("\n")
  .filter((line) => /^\s*-\s*image:/.test(line));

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
      // The job body runs up to the next job header, whatever the executor block length.
      const next = lines.findIndex(
        (line, index) => index > at && /^ {2}[\w-]+:$/.test(line),
      );
      const steps = lines.slice(at, next === -1 ? undefined : next).join("\n");
      // The gate precedes checkout, so a branch without a pull request stays cheap.
      expect(steps, `job ${name}`).toMatch(/- trigger-gate\n\s+- checkout/);
    }
  });

  it("runs the real gate command: halts only off dev without a pull request", () => {
    const gate =
      /name: Stop unless[^\n]*\n\s+command: \|\n((?:\s{12}.*\n)+)/.exec(config);
    expect(gate).not.toBeNull();
    const dir = mkdtempSync(join(tmpdir(), "gate-"));
    writeFileSync(join(dir, "circleci-agent"), "#!/bin/sh\necho HALT\n");
    chmodSync(join(dir, "circleci-agent"), 0o755);
    const run = (branch: string, pr: string) =>
      spawnSync("sh", ["-c", gate![1]], {
        encoding: "utf8",
        env: {
          PATH: `${dir}:${process.env.PATH}`,
          CIRCLE_BRANCH: branch,
          CIRCLE_PULL_REQUEST: pr,
        },
      }).stdout;
    expect(run("dev", "")).not.toContain("HALT");
    expect(run("feature", "https://github.com/o/r/pull/1")).not.toContain(
      "HALT",
    );
    expect(run("feature", "")).toContain("HALT");
  });

  it("compares a pull request with the merge base with origin/dev, a push to dev with the pipeline base", () => {
    expect(
      active.match(/base="\$\(scripts\/ci\/base\.sh\)" \|\| exit 1/g),
    ).toHaveLength(2);
    expect(active.match(/plan --base "\$base"/g)).toHaveLength(2);
    expect(active).not.toMatch(/--base "<< /);
    const root = mkdtempSync(join(tmpdir(), "base-"));
    const git = (cwd: string, ...args: string[]) =>
      execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
    const origin = join(root, "origin");
    git(root, "init", "-q", "-b", "dev", origin);
    for (const [k, v] of [
      ["user.name", "t"],
      ["user.email", "t@t"],
    ]) {
      git(origin, "config", k, v);
    }
    git(origin, "commit", "-q", "--allow-empty", "-m", "a");
    const fork = git(origin, "rev-parse", "HEAD");
    git(origin, "commit", "-q", "--allow-empty", "-m", "b");
    const clone = join(root, "clone");
    git(root, "clone", "-q", origin, clone);
    for (const [k, v] of [
      ["user.name", "t"],
      ["user.email", "t@t"],
    ]) {
      git(clone, "config", k, v);
    }
    git(clone, "checkout", "-q", "-b", "feature", fork);
    git(clone, "commit", "-q", "--allow-empty", "-m", "c");
    git(clone, "commit", "-q", "--allow-empty", "-m", "d");
    const script = join(process.cwd(), "scripts/ci/base.sh");
    const base = (branch: string, pr: string) =>
      execFileSync("sh", [script], {
        cwd: clone,
        encoding: "utf8",
        env: {
          PATH: process.env.PATH,
          CIRCLE_BRANCH: branch,
          CIRCLE_PULL_REQUEST: pr,
          PIPELINE_BASE: "pipelinebase",
        },
      }).trim();
    expect(base("feature", "https://github.com/o/r/pull/1")).toBe(fork);
    expect(base("dev", "")).toBe("pipelinebase");
    // A pull request from a branch named dev still takes the merge-base path.
    git(clone, "checkout", "-q", "-B", "dev", "feature");
    expect(base("dev", "https://github.com/o/r/pull/2")).toBe(fork);
    git(clone, "checkout", "-q", "feature");
    // Failures must be loud, never an empty base.
    const failing = (cwd: string, pr = "https://github.com/o/r/pull/1") =>
      spawnSync("sh", [script], {
        cwd,
        encoding: "utf8",
        env: {
          PATH: process.env.PATH,
          CIRCLE_BRANCH: "feature",
          CIRCLE_PULL_REQUEST: pr,
        },
      });
    git(clone, "remote", "set-url", "origin", join(root, "missing"));
    expect(failing(clone).status).not.toBe(0);
    // No common ancestor: an orphan branch against a dev with unrelated history.
    git(clone, "remote", "set-url", "origin", origin);
    git(clone, "checkout", "-q", "--orphan", "unrelated");
    git(clone, "commit", "-q", "--allow-empty", "-m", "x");
    const orphan = failing(clone);
    expect(orphan.status).not.toBe(0);
    expect(orphan.stderr).toContain("no merge base");
    // First push to dev: no pipeline base falls back to HEAD~1, never empty.
    git(clone, "checkout", "-q", "feature");
    const first = spawnSync("sh", [script], {
      cwd: clone,
      encoding: "utf8",
      env: { PATH: process.env.PATH, CIRCLE_BRANCH: "dev", PIPELINE_BASE: "" },
    });
    expect(first.status).toBe(0);
    expect(first.stdout.trim()).toBe("HEAD~1");
  });

  it("makes affected.ts refuse an explicitly empty --base", () => {
    const run = (...args: string[]) =>
      spawnSync("node", ["scripts/ci/affected.ts", "plan", ...args], {
        encoding: "utf8",
      });
    const empty = run("--base", "");
    expect(empty.status).not.toBe(0);
    expect(empty.stderr).toContain("empty revision");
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

// Heavy lane: text reads of the active lines, like the checks above (no YAML parser in the repo).
describe("CircleCI heavy lane", () => {
  const activeLines = active.split("\n");

  // Lines nested under the key or item that starts the block.
  const block = (name: string, indent: number, after = 0): string => {
    const at = activeLines.findIndex(
      (line, index) =>
        index >= after &&
        indentOf(line) === indent &&
        line.trim() === `${name}:`,
    );
    expect(at, `${name} not found`).toBeGreaterThanOrEqual(0);
    const out: string[] = [];
    for (const line of activeLines.slice(at + 1)) {
      if (line.trim() !== "" && indentOf(line) <= indent) break;
      out.push(line);
    }
    return out.join("\n");
  };
  const parameter = (name: string) => block(name, 2);
  const workflowsAt = activeLines.findIndex((line) => /^workflows:/.test(line));
  const workflow = (name: string) => block(name, 2, workflowsAt);
  const job = (name: string) => block(name, 2);

  it("declares run_heavy as a boolean that defaults to false", () => {
    const body = parameter("run_heavy");
    expect(body).toMatch(/type:\s*boolean/);
    expect(body).toMatch(/default:\s*false/);
  });

  it("declares heavy_zone as an enum of docker, e2e and all", () => {
    const body = parameter("heavy_zone");
    expect(body).toMatch(/type:\s*enum/);
    expect(body).toMatch(/enum:\s*\[docker, e2e, all\]/);
  });

  it.each([
    ["heavy-docker", "docker"],
    ["heavy-e2e", "e2e"],
  ])("gates workflow %s on dev or run_heavy, and its zone", (name, zone) => {
    const body = workflow(name);
    expect(body).toContain("<< pipeline.parameters.run_heavy >>");
    // Runs on dev without parameters; any other branch needs run_heavy.
    expect(body).toMatch(
      /or:\s*\n\s*- equal: \[dev, << pipeline\.git\.branch >>\]\s*\n\s*- << pipeline\.parameters\.run_heavy >>/,
    );
    expect(body).toContain(
      `equal: [${zone}, << pipeline.parameters.heavy_zone >>]`,
    );
    expect(body).toContain(
      "equal: [all, << pipeline.parameters.heavy_zone >>]",
    );
    expect(body).toMatch(new RegExp(`jobs:\\s*\\n\\s*- ${name}\\s*$`));
  });

  it("keeps the light lane off when run_heavy is true", () => {
    const body = workflow("light-lane");
    expect(body).toMatch(/not:\s*<< pipeline\.parameters\.run_heavy >>/);
    expect(body).toMatch(/- root\b/);
    expect(body).toMatch(/- server\b/);
  });

  it("runs the smoke test, multi-user suite and log checks in heavy-e2e", () => {
    const body = job("heavy-e2e");
    expect(body).toContain("node scripts/smoke.ts http://127.0.0.1:3000");
    expect(body).toContain("playwright.multiuser.config.ts");
    expect(body).toMatch(/EgressBlockedError/);
    expect(body).toMatch(/grep -F -e "\$E2E_ADMIN_KEY" -e "\$E2E_PASSWORD"/);
  });

  it.each(["heavy-docker", "heavy-e2e"])(
    "always tears down the stack with its volumes in %s",
    (name) => {
      const body = job(name);
      expect(body).toMatch(
        /when: always\s*\n\s*command: (?:\w+="\$\{\w+:-[^}]+\}" )*docker compose down --volumes/,
      );
    },
  );

  it("cleanup defaults every variable the compose files require", () => {
    const body = job("heavy-e2e");
    for (const name of ["E2E_ADMIN_KEY", "E2E_PASSWORD", "SESSION_SECRET"]) {
      expect(body).toContain(`${name}="\${${name}:-`);
    }
  });

  it("does not depend on nvm, which the machine image lacks", () => {
    expect(readFileSync(".circleci/config.yml", "utf8")).not.toContain(
      "nvm.sh",
    );
  });

  it("installs the .nvmrc Node from the verified official tarball", () => {
    const config = readFileSync(".circleci/config.yml", "utf8");
    expect(config).toContain("https://nodejs.org/dist/");
    expect(config).toContain("SHASUMS256.txt");
    expect(config).toContain("sha256sum -c");
    expect(config).toContain('$HOME/node/bin:$PATH"\' >> "$BASH_ENV"');
  });

  it.each(["heavy-docker", "heavy-e2e"])(
    "draws credentials before the first docker compose step in %s",
    (name) => {
      const body = job(name);
      const draw = body.indexOf("- draw-credentials:");
      const compose = body.indexOf("docker compose");
      expect(draw).toBeGreaterThan(-1);
      expect(draw).toBeLessThan(compose);
    },
  );

  it("builds the image once and checks the image compose built", () => {
    const body = job("heavy-docker");
    expect(body).not.toMatch(/docker build\b/);
    expect(body).toContain("docker compose build");
    expect(body).toContain("--wait-timeout 240");
    expect(body).not.toContain("crm:ci");
  });
});
