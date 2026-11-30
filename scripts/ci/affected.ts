// Affected-files selector for the CI light lane (decisions E10 and E13 in
// docs/PRD.md). It reads what a push changed and prints the checks to run:
//
//   node scripts/ci/affected.ts plan --base <revision> --out plan.json
//   node scripts/ci/affected.ts work root               (exit 0 when root has checks)
//   node scripts/ci/affected.ts has root.typecheck      (exit 0 when non-empty)
//   node scripts/ci/affected.ts list root.related       (one entry per line)
//
// Rules:
//   - documentation only: nothing runs, the gate is green;
//   - lockfile or configuration change: typecheck and build, never the suite;
//   - modified test files plus the tests importing a modified source file
//     (the CI runs `vitest related` on the files listed under `related`);
//   - a modified server source file is also passed to the root `vitest related`
//     (the provider tests import the server app); the `app` project runs no
//     test for a server-only change. A change in server/migrations/ (read by
//     fs, not imported) runs the whole provider project and the whole server
//     suite;
//   - a change under .circleci/ or scripts/ci/ adds scripts/ci/*.test.ts to
//     the root related run;
//   - server tests only when server/ changed; any live server code change
//     also runs test/egress.test.ts;
//   - a test file removed, or with fewer test cases, or with newly disabled
//     cases, fails the gate (no test weakened).

import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

export type Status = "A" | "M" | "D" | "R" | "C" | "T";
export type Change = { status: Status; path: string; oldPath?: string };

export type Plan = {
  base: string;
  changed: string[];
  // Test weakening found in the diff; any entry fails the gate.
  violations: string[];
  root: {
    registry: boolean;
    lint: string[];
    typecheck: boolean;
    // Files for `vitest related` at the repository root.
    related: string[];
    // Run the whole `provider` project (server/migrations/ changed).
    providerAll: boolean;
    // True when any root test runs: related files or the whole provider project.
    tests: boolean;
    build: boolean;
  };
  server: {
    typecheck: boolean;
    // Files for `vitest related` run from server/, relative to server/.
    related: string[];
    // Run the whole server suite (server/migrations/ changed).
    all: boolean;
  };
};

// The empty tree object: a diff against it lists every file.
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

const DOC = [
  /\.(md|mdx|txt|rst)$/i,
  /^(docs?|adr)\//,
  /^(LICENSE|NOTICE|CODEOWNERS)/,
];

const ROOT_CONFIG = [
  /^package(-lock)?\.json$/,
  /^tsconfig[^/]*\.json$/,
  /^vite[^/]*\.config\.[cm]?[jt]s$/,
  /^vitest[^/]*\.config\.[cm]?[jt]s$/,
  /^eslint\.config\.[cm]?js$/,
  /^\.(nvmrc|npmrc|prettierrc[^/]*|prettierignore)$/,
  /^(makefile|Makefile|components\.json|harness\.config\.json)$/,
  /^\.circleci\//,
];

const SERVER_CONFIG = [
  /^server\/package(-lock)?\.json$/,
  /^server\/tsconfig[^/]*\.json$/,
  /^server\/vitest[^/]*\.config\.[cm]?[jt]s$/,
];

const SERVER_MIGRATIONS = /^server\/migrations\//;
// Run for any live server code change: the secret-leak guarantee (no outbound
// call outside the configured Stalwart address) must hold after every change,
// even when no test imports the changed file.
const EGRESS_TEST = "test/egress.test.ts";
const CI_FILES = /^(\.circleci\/|scripts\/ci\/)/;

const APP_SURFACE = [/^src\//, /^public\//, /^index\.html$/];
const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/;
const LINTABLE = /\.(mjs|ts|tsx)$/;

const matches = (patterns: RegExp[], path: string) =>
  patterns.some((pattern) => pattern.test(path));

const unique = (values: string[]) => [...new Set(values)];

export const isTestFile = (path: string) => TEST_FILE.test(path);

// Parses `git diff --name-status -z -M` output.
export const parseNameStatus = (output: string): Change[] => {
  const fields = output.split("\0");
  const changes: Change[] = [];
  for (let i = 0; i < fields.length && fields[i] !== "";) {
    const status = fields[i][0] as Status;
    if (status === "R" || status === "C") {
      changes.push({ status, oldPath: fields[i + 1], path: fields[i + 2] });
      i += 3;
    } else {
      changes.push({ status, path: fields[i + 1] });
      i += 2;
    }
  }
  return changes;
};

const NO_MOVE =
  "moving cases to a new file in the same push still fails the gate (no test may be removed)";

// Limitation: a table row of it.each / test.each is not counted as a case.
const TEST_CASE = /^\s*(?:it|test)(?:\.\w+)*\s*\(/;
const DISABLED_CASE =
  /^\s*(?:(?:it|test|describe)\.(?:skip|todo|fixme)\b|x(?:it|describe)\s*\()/;

const countLines = (source: string, pattern: RegExp) =>
  source.split("\n").filter((line) => pattern.test(line)).length;

export type TestVersions = { change: Change; before?: string; after?: string };

// A test file removed or reduced in the diff is a weakened test.
export const findWeakenedTests = (versions: TestVersions[]): string[] => {
  const violations: string[] = [];
  for (const { change, before, after } of versions) {
    const origin = change.oldPath ?? change.path;
    if (!isTestFile(origin)) {
      continue;
    }
    if (change.status === "D") {
      violations.push(`${origin}: test file removed; ${NO_MOVE}`);
    } else if (!isTestFile(change.path)) {
      violations.push(`${origin}: test file renamed to a non-test file`);
    } else if (before !== undefined && after !== undefined) {
      const casesBefore = countLines(before, TEST_CASE);
      const casesAfter = countLines(after, TEST_CASE);
      if (casesAfter < casesBefore) {
        violations.push(
          `${change.path}: test cases reduced from ${casesBefore} to ${casesAfter}; ${NO_MOVE}`,
        );
      }
      const disabledBefore = countLines(before, DISABLED_CASE);
      const disabledAfter = countLines(after, DISABLED_CASE);
      if (disabledAfter > disabledBefore) {
        violations.push(
          `${change.path}: ${disabledAfter - disabledBefore} test case(s) newly disabled`,
        );
      }
    }
  }
  return violations;
};

export const selectChecks = (
  changes: Change[],
  options: { base?: string; violations?: string[]; ciTests?: string[] } = {},
): Plan => {
  const live = changes.filter((change) => change.status !== "D");
  const livePaths = live.map((change) => change.path);
  const touched = unique(changes.map((change) => change.path));
  const relevant = touched.filter((path) => !matches(DOC, path));

  const server = relevant.filter((path) => path.startsWith("server/"));
  const serverCode = server.filter((path) => !matches(SERVER_CONFIG, path));
  const root = relevant.filter((path) => !path.startsWith("server/"));
  const rootConfig = root.filter((path) => matches(ROOT_CONFIG, path));
  const rootCode = root.filter((path) => !matches(ROOT_CONFIG, path));

  const migrations = server.some((path) => SERVER_MIGRATIONS.test(path));
  // Server sources the root provider tests may import (not tests, not data).
  const serverSources = serverCode.filter(
    (path) =>
      livePaths.includes(path) &&
      !isTestFile(path) &&
      !SERVER_MIGRATIONS.test(path) &&
      !path.startsWith("server/test/"),
  );
  // Live server code: not config, not migrations, not deleted.
  const serverLive = serverCode.some(
    (path) => livePaths.includes(path) && !SERVER_MIGRATIONS.test(path),
  );
  const ciTests = touched.some((path) => CI_FILES.test(path))
    ? (options.ciTests ?? [])
    : [];
  const rootRelated = unique([
    ...rootCode.filter((path) => livePaths.includes(path)),
    ...serverSources,
    ...ciTests,
  ]);

  const buildsApp =
    rootConfig.length > 0 ||
    rootCode.some((path) => matches(APP_SURFACE, path));

  return {
    base: options.base ?? "",
    changed: touched,
    violations: options.violations ?? [],
    root: {
      registry: root.length > 0,
      lint: rootCode.filter(
        (path) => livePaths.includes(path) && LINTABLE.test(path),
      ),
      typecheck: buildsApp,
      related: rootRelated,
      providerAll: migrations,
      tests: rootRelated.length > 0 || migrations,
      build: buildsApp,
    },
    server: {
      all: migrations,
      typecheck: server.length > 0,
      related: unique([
        ...serverCode
          .filter(
            (path) => livePaths.includes(path) && !SERVER_MIGRATIONS.test(path),
          )
          .map((path) => path.slice("server/".length)),
        ...(serverLive ? [EGRESS_TEST] : []),
      ]),
    },
  };
};

// True when the plan asks for any check at all, or for one side only.
export const hasWork = (plan: Plan, scope?: "root" | "server") => {
  const root =
    plan.root.registry ||
    plan.root.lint.length > 0 ||
    plan.root.typecheck ||
    plan.root.tests ||
    plan.root.build;
  const server =
    plan.server.typecheck || plan.server.related.length > 0 || plan.server.all;
  return scope === "root" ? root : scope === "server" ? server : root || server;
};

const git = (args: string[]) =>
  execFileSync("git", args, {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "ignore"],
  });

const resolves = (revision: string) => {
  try {
    git(["rev-parse", "--verify", "--quiet", `${revision}^{commit}`]);
    return true;
  } catch {
    return false;
  }
};

// CircleCI gives the previous build's revision; it is empty on a first build and
// unknown after a force-push. Fall back to the first parent of HEAD (the same
// as HEAD~1, which for a merge commit is the branch merged into), then to the
// empty tree.
export const resolveBase = (
  candidate: string | undefined,
  exists: (revision: string) => boolean = resolves,
): string => {
  const wanted = candidate?.trim();
  if (wanted && !/^0+$/.test(wanted) && exists(wanted)) {
    return wanted;
  }
  return exists("HEAD~1") ? "HEAD~1" : EMPTY_TREE;
};

const show = (revision: string, path: string): string | undefined => {
  try {
    return git(["show", `${revision}:${path}`]);
  } catch {
    return undefined;
  }
};

const listCiTests = (): string[] => {
  try {
    return readdirSync("scripts/ci")
      .filter(isTestFile)
      .sort()
      .map((name) => `scripts/ci/${name}`);
  } catch {
    return [];
  }
};

export const planFromGit = (candidate?: string): Plan => {
  const base = resolveBase(candidate);
  const changes = parseNameStatus(
    git(["diff", "--name-status", "-z", "-M", base, "HEAD"]),
  );
  const versions = changes
    .filter((change) => isTestFile(change.oldPath ?? change.path))
    .map((change) => ({
      change,
      before: show(base, change.oldPath ?? change.path),
      after: change.status === "D" ? undefined : show("HEAD", change.path),
    }));
  return selectChecks(changes, {
    base,
    violations: findWeakenedTests(versions),
    ciTests: listCiTests(),
  });
};

const valueAt = (plan: Plan, key: string): unknown =>
  key
    .split(".")
    .reduce<unknown>(
      (node, part) => (node as Record<string, unknown> | undefined)?.[part],
      plan,
    );

if (import.meta.main) {
  const [command, ...args] = process.argv.slice(2);
  const option = (name: string) => {
    const at = args.indexOf(name);
    return at === -1 ? undefined : args[at + 1];
  };
  if (command === "plan") {
    if (option("--base")?.trim() === "") {
      console.error("affected.ts: --base was given an empty revision");
      process.exit(1);
    }
    const plan = planFromGit(option("--base"));
    const json = `${JSON.stringify(plan, null, 2)}\n`;
    writeFileSync(option("--out") ?? "affected-plan.json", json);
    // eslint-disable-next-line no-console
    console.log(json);
    if (plan.violations.length > 0) {
      console.error(`Gate red:\n- ${plan.violations.join("\n- ")}`);
      process.exitCode = 1;
    }
  } else if (command === "has" || command === "list" || command === "work") {
    // `has`/`list`/`work` read the plan file written by `plan`.
    const file = option("--plan") ?? "affected-plan.json";
    const plan: Plan = JSON.parse(readFileSync(file, "utf8"));
    if (command === "work") {
      const scope = args.find((a) => a === "root" || a === "server");
      process.exitCode = hasWork(plan, scope) ? 0 : 1;
    } else {
      const value = valueAt(plan, args.find((a) => !a.startsWith("--")) ?? "");
      if (command === "list" && Array.isArray(value)) {
        // eslint-disable-next-line no-console
        console.log(value.join("\n"));
      }
      const present = Array.isArray(value) ? value.length > 0 : Boolean(value);
      process.exitCode = present ? 0 : 1;
    }
  } else {
    console.error(
      "Usage: affected.ts plan|has|list|work [root|server] [key] [--base rev]",
    );
    process.exitCode = 2;
  }
}
