import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  findWeakenedTests,
  hasWork,
  parseNameStatus,
  planFromGit,
  resolveBase,
  selectChecks,
  type Change,
} from "./affected.ts";

// The message must tell that moving cases to a new file does not pass the gate.
const NO_MOVE =
  "moving cases to a new file in the same push still fails the gate (no test may be removed)";

const modified = (...paths: string[]): Change[] =>
  paths.map((path) => ({ status: "M", path }));

describe("selectChecks", () => {
  it("selects only the mail tests for a change in the mail module", () => {
    const plan = selectChecks(
      modified("src/components/atomic-crm/mail/MailList.tsx"),
    );

    expect(plan.root.related).toEqual([
      "src/components/atomic-crm/mail/MailList.tsx",
    ]);
    expect(plan.server.related).toEqual([]);
    expect(plan.server.typecheck).toBe(false);
  });

  it("selects the modified test files together with modified sources", () => {
    const plan = selectChecks(
      modified(
        "src/components/atomic-crm/mail/MailList.tsx",
        "src/components/atomic-crm/mail/MailList.test.tsx",
      ),
    );

    expect(plan.root.related).toEqual([
      "src/components/atomic-crm/mail/MailList.tsx",
      "src/components/atomic-crm/mail/MailList.test.tsx",
    ]);
  });

  it("selects server tests only, and no front test, for a server change", () => {
    const plan = selectChecks(modified("server/src/auth/session.ts"));

    expect(plan.server.related).toEqual([
      "src/auth/session.ts",
      "test/egress.test.ts",
    ]);
    expect(plan.server.typecheck).toBe(true);
    // The server source is passed to the root related run so the provider tests
    // that import it run; no front file, hence no `app` project test.
    expect(plan.root.related).toEqual(["server/src/auth/session.ts"]);
    expect(plan.root.typecheck).toBe(false);
    expect(plan.root.build).toBe(false);
    expect(plan.root.lint).toEqual([]);
  });

  it("passes a modified server source, but not a server test, to the root related run", () => {
    const plan = selectChecks(
      modified("server/src/auth/session.ts", "server/test/auth.test.ts"),
    );

    expect(plan.root.related).toEqual(["server/src/auth/session.ts"]);
    expect(plan.root.tests).toBe(true);
    expect(plan.server.related).toEqual([
      "src/auth/session.ts",
      "test/auth.test.ts",
      "test/egress.test.ts",
    ]);
  });

  it("keeps a server lockfile or config change out of the root related run", () => {
    const plan = selectChecks(
      modified("server/package-lock.json", "server/tsconfig.json"),
    );

    expect(plan.root.related).toEqual([]);
    expect(plan.root.tests).toBe(false);
  });

  it("runs the whole provider project and the whole server suite for a migration change", () => {
    const plan = selectChecks(modified("server/migrations/0007_mail.sql"));

    expect(plan.root.providerAll).toBe(true);
    expect(plan.root.tests).toBe(true);
    expect(plan.root.related).toEqual([]);
    expect(plan.server.all).toBe(true);
    expect(plan.server.related).toEqual([]);
    expect(hasWork(plan, "root")).toBe(true);
    expect(hasWork(plan, "server")).toBe(true);
  });

  it("does not run the whole suites for an ordinary server change", () => {
    const plan = selectChecks(modified("server/src/a.ts"));

    expect(plan.root.providerAll).toBe(false);
    expect(plan.server.all).toBe(false);
  });

  it.each([".circleci/config.yml", "scripts/ci/affected.ts"])(
    "adds the CI test files to the root related run for a change in %s",
    (path) => {
      const plan = selectChecks(modified(path), {
        ciTests: ["scripts/ci/affected.test.ts", "scripts/ci/ciConfig.test.ts"],
      });

      expect(plan.root.related).toEqual(
        expect.arrayContaining([
          "scripts/ci/affected.test.ts",
          "scripts/ci/ciConfig.test.ts",
        ]),
      );
      expect(plan.root.tests).toBe(true);
    },
  );

  it("does not add the CI test files for an unrelated change", () => {
    const plan = selectChecks(modified("src/a.ts"), {
      ciTests: ["scripts/ci/ciConfig.test.ts"],
    });

    expect(plan.root.related).toEqual(["src/a.ts"]);
  });

  it("runs no server check when only the front changed", () => {
    const plan = selectChecks(modified("src/components/atomic-crm/App.tsx"));

    expect(plan.server).toEqual({ all: false, typecheck: false, related: [] });
  });

  it("selects nothing, and the gate stays green, for a documentation change", () => {
    const plan = selectChecks(
      modified("docs/PRD.md", "README.md", "adr/ADR-010-x.md", "doc/a.mdx"),
    );

    expect(hasWork(plan)).toBe(false);
    expect(plan.violations).toEqual([]);
  });

  it.each([
    "package-lock.json",
    "package.json",
    "tsconfig.app.json",
    "vite.config.ts",
    "vitest.config.ts",
    "eslint.config.js",
    ".nvmrc",
    ".circleci/config.yml",
  ])("runs typecheck and build only for %s", (path) => {
    const plan = selectChecks(modified(path));

    expect(plan.root.typecheck).toBe(true);
    expect(plan.root.build).toBe(true);
    expect(plan.root.related).toEqual([]);
    expect(plan.root.lint).toEqual([]);
    expect(plan.server.related).toEqual([]);
  });

  it("runs the server typecheck only for a server lockfile change", () => {
    const plan = selectChecks(modified("server/package-lock.json"));

    expect(plan.server).toEqual({ all: false, typecheck: true, related: [] });
    expect(plan.root.typecheck).toBe(false);
    expect(plan.root.build).toBe(false);
  });

  it("combines a lockfile change with a source change without widening to the suite", () => {
    const plan = selectChecks(
      modified("package-lock.json", "src/lib/utils.ts"),
    );

    expect(plan.root.related).toEqual(["src/lib/utils.ts"]);
    expect(plan.root.typecheck).toBe(true);
  });

  it("lints only the modified lintable files that still exist", () => {
    const plan = selectChecks([
      { status: "M", path: "src/a.ts" },
      { status: "A", path: "scripts/b.mjs" },
      { status: "M", path: "src/style.css" },
      { status: "D", path: "src/gone.ts" },
    ]);

    expect(plan.root.lint).toEqual(["src/a.ts", "scripts/b.mjs"]);
    expect(plan.root.related).toEqual([
      "src/a.ts",
      "scripts/b.mjs",
      "src/style.css",
    ]);
  });

  it("keeps the registry check for a front change and drops it for server or doc changes", () => {
    expect(selectChecks(modified("src/a.ts")).root.registry).toBe(true);
    expect(selectChecks(modified("server/src/a.ts")).root.registry).toBe(false);
    expect(selectChecks(modified("docs/a.md")).root.registry).toBe(false);
  });

  it("does not run the build for a change that only touches scripts", () => {
    const plan = selectChecks(modified("scripts/ci/affected.ts"));

    expect(plan.root.build).toBe(false);
    expect(plan.root.related).toEqual(["scripts/ci/affected.ts"]);
  });
});

describe("findWeakenedTests", () => {
  const cases = (n: number, extra = "") =>
    Array.from({ length: n }, (_, i) => `  it("case ${i}", () => {});`)
      .join("\n")
      .concat(extra);

  it("fails the gate when a test file is removed", () => {
    const violations = findWeakenedTests([
      { change: { status: "D", path: "src/a.test.ts" }, before: cases(2) },
    ]);

    expect(violations).toEqual([
      `src/a.test.ts: test file removed; ${NO_MOVE}`,
    ]);
  });

  it("says that moving cases to a new file in the same push still fails the gate", () => {
    const violations = findWeakenedTests([
      {
        change: { status: "M", path: "src/a.test.ts" },
        before: cases(3),
        after: cases(1),
      },
      { change: { status: "A", path: "src/b.test.ts" }, after: cases(2) },
    ]);

    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("moving cases to a new file");
  });

  it("fails the gate when a test file loses test cases", () => {
    const violations = findWeakenedTests([
      {
        change: { status: "M", path: "server/test/auth.test.ts" },
        before: cases(3),
        after: cases(2),
      },
    ]);

    expect(violations).toEqual([
      `server/test/auth.test.ts: test cases reduced from 3 to 2; ${NO_MOVE}`,
    ]);
  });

  it("fails the gate when a test case is newly skipped", () => {
    const violations = findWeakenedTests([
      {
        change: { status: "M", path: "src/a.test.ts" },
        before: cases(2),
        after: cases(2).replace('it("case 0"', 'it.skip("case 0"'),
      },
    ]);

    expect(violations).toEqual([
      "src/a.test.ts: 1 test case(s) newly disabled",
    ]);
  });

  it("fails the gate when a test file is renamed to a non-test file", () => {
    const violations = findWeakenedTests([
      {
        change: { status: "R", oldPath: "src/a.test.ts", path: "src/a.ts" },
        before: cases(1),
        after: cases(1),
      },
    ]);

    expect(violations).toHaveLength(1);
  });

  it("accepts added cases, a rename that stays a test, and a new test file", () => {
    const violations = findWeakenedTests([
      {
        change: { status: "M", path: "src/a.test.ts" },
        before: cases(2),
        after: cases(3),
      },
      {
        change: {
          status: "R",
          oldPath: "src/b.test.ts",
          path: "src/c.test.ts",
        },
        before: cases(2),
        after: cases(2),
      },
      { change: { status: "A", path: "src/d.test.ts" }, after: cases(1) },
    ]);

    expect(violations).toEqual([]);
  });

  it("ignores removed files that are not tests", () => {
    const violations = findWeakenedTests([
      { change: { status: "D", path: "src/helper.ts" }, before: "x" },
    ]);

    expect(violations).toEqual([]);
  });
});

describe("parseNameStatus", () => {
  it("reads additions, deletions and renames from -z output", () => {
    const output = "M\0a.ts\0D\0b.ts\0R097\0old.ts\0new.ts\0";

    expect(parseNameStatus(output)).toEqual([
      { status: "M", path: "a.ts" },
      { status: "D", path: "b.ts" },
      { status: "R", oldPath: "old.ts", path: "new.ts" },
    ]);
  });

  it("returns no change for an empty diff", () => {
    expect(parseNameStatus("")).toEqual([]);
  });
});

describe("resolveBase", () => {
  const known =
    (...revisions: string[]) =>
    (revision: string) =>
      revisions.includes(revision);

  it("uses the CircleCI base revision when it exists in the clone", () => {
    expect(resolveBase("abc123", known("abc123", "HEAD~1"))).toBe("abc123");
  });

  it.each([undefined, "", "0000000000000000000000000000000000000000"])(
    "falls back to HEAD~1 when the base revision is %j",
    (candidate) => {
      expect(resolveBase(candidate, known("HEAD~1"))).toBe("HEAD~1");
    },
  );

  it("falls back to HEAD~1 when the base revision is unknown (force-push)", () => {
    expect(resolveBase("deadbeef", known("HEAD~1"))).toBe("HEAD~1");
  });

  it("falls back to the empty tree on a repository with a single commit", () => {
    expect(resolveBase(undefined, known())).toBe(
      "4b825dc642cb6eb9a060e54bf8d69288fbee4904",
    );
  });
});

describe("planFromGit", () => {
  let repo: string;
  let previousDirectory: string;

  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();
  const write = (path: string, content: string) => {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), content);
  };
  const commit = (message: string) => {
    git("add", "-A");
    git("commit", "-q", "-m", message);
    return git("rev-parse", "HEAD");
  };

  beforeEach(() => {
    previousDirectory = process.cwd();
    repo = mkdtempSync(join(tmpdir(), "affected-"));
    git("init", "-q", "-b", "dev");
    git("config", "user.name", "Test");
    git("config", "user.email", "test@example.invalid");
    git("config", "commit.gpgsign", "false");
    write("src/a.ts", "export const a = 1;\n");
    write("src/a.test.ts", 'it("a", () => {});\nit("b", () => {});\n');
    write("docs/x.md", "x\n");
    commit("base");
    process.chdir(repo);
  });

  afterEach(() => {
    process.chdir(previousDirectory);
    rmSync(repo, { recursive: true, force: true });
  });

  it("covers every commit of a push through the base revision", () => {
    const base = git("rev-parse", "HEAD");
    write("docs/x.md", "y\n");
    commit("doc");
    write("server/src/auth/s.ts", "export {};\n");
    commit("server");

    const plan = planFromGit(base);

    expect(plan.changed.sort()).toEqual(["docs/x.md", "server/src/auth/s.ts"]);
    expect(plan.server.related).toEqual([
      "src/auth/s.ts",
      "test/egress.test.ts",
    ]);
  });

  it("compares a doc-only commit against HEAD~1 and finds no work", () => {
    write("docs/x.md", "y\n");
    commit("doc");

    const plan = planFromGit(undefined);

    expect(hasWork(plan)).toBe(false);
    expect(plan.violations).toEqual([]);
  });

  it("compares a merge commit against its first parent", () => {
    git("checkout", "-q", "-b", "feature");
    write("src/b.ts", "export const b = 1;\n");
    commit("feature work");
    git("checkout", "-q", "dev");
    write("docs/x.md", "z\n");
    commit("dev doc");
    git("merge", "-q", "--no-ff", "-m", "merge", "feature");

    const plan = planFromGit(undefined);

    expect(plan.changed).toEqual(["src/b.ts"]);
  });

  it("reports a violation when the push removes a test case", () => {
    write("src/a.test.ts", 'it("a", () => {});\n');
    commit("weaken");

    const plan = planFromGit(undefined);

    expect(plan.violations).toEqual([
      `src/a.test.ts: test cases reduced from 2 to 1; ${NO_MOVE}`,
    ]);
  });

  it("reports a violation when the push deletes a test file", () => {
    git("rm", "-q", "src/a.test.ts");
    commit("delete test");

    expect(planFromGit(undefined).violations).toEqual([
      `src/a.test.ts: test file removed; ${NO_MOVE}`,
    ]);
  });
});
