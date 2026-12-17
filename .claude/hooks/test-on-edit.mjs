#!/usr/bin/env node
// PostToolUse(Write|Edit): run the vitest test files colocated with the file just edited
// (same directory, same basename with .test.ts / .test.tsx; a test file runs itself).
// Scope: .ts/.tsx under src/ or server/src/ only. No colocated test: exit 0 at once.
// Exit 2 on a test failure (output tail on stderr), 0 otherwise.
// Opt out with HARNESS_TEST_ON_EDIT=0. The full `vitest related` stays with the
// checker and test pipeline steps (it is too slow for a per-edit hook).

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const TIMEOUT_MS = 60_000;
const MAX_TAIL_LINES = 60;
const CODE_FILE = /\.(ts|tsx)$/;
const TEST_FILE = /\.test\.(ts|tsx)$/;

const defaultRunner = (cmd, args, opts) => spawnSync(cmd, args, opts);

export function run({
  input,
  env = process.env,
  cwd = process.cwd(),
  runner = defaultRunner,
  exists = existsSync,
}) {
  if (env.HARNESS_TEST_ON_EDIT === "0") return { code: 0, stderr: "" };
  const filePath = input?.tool_input?.file_path;
  if (!filePath || !CODE_FILE.test(filePath)) return { code: 0, stderr: "" };

  const root = env.CLAUDE_PROJECT_DIR || cwd;
  const rel = relative(root, resolve(root, filePath)).split(sep).join("/");
  const inServer = rel.startsWith("server/src/");
  if (!inServer && !rel.startsWith("src/")) return { code: 0, stderr: "" };

  const candidates = TEST_FILE.test(rel)
    ? [rel]
    : [".test.ts", ".test.tsx"].map((ext) => rel.replace(CODE_FILE, ext));
  const tests = candidates.filter((c) => exists(resolve(root, c)));
  if (tests.length === 0) return { code: 0, stderr: "" };

  const runCwd = inServer ? resolve(root, "server") : root;
  const targets = inServer
    ? tests.map((t) => t.slice("server/".length))
    : tests;
  const r = runner("npx", ["vitest", "run", ...targets, "--passWithNoTests"], {
    cwd: runCwd,
    env: { ...env, CI: "true" },
    encoding: "utf8",
    timeout: TIMEOUT_MS,
  });

  if (r.error) {
    // Tool-level failure (timeout, spawn error): warn, never block the edit.
    return {
      code: 0,
      stderr: `test-on-edit: skipped for ${rel}: ${r.error.message}\n`,
    };
  }
  if (r.status === 0) return { code: 0, stderr: "" };
  const tail = `${r.stdout ?? ""}\n${r.stderr ?? ""}`
    .trim()
    .split("\n")
    .slice(-MAX_TAIL_LINES)
    .join("\n");
  return {
    code: 2,
    stderr: `test-on-edit: colocated tests failed for ${rel}\n${tail}\n`,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let input = {};
  try {
    input = JSON.parse(readFileSync(0, "utf8"));
  } catch {
    process.exit(0);
  }
  const { code, stderr } = run({ input });
  if (stderr) process.stderr.write(stderr);
  process.exit(code);
}
