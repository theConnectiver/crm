#!/usr/bin/env node
// PostToolUse(Write|Edit): run the vitest tests related to the file just edited.
// Scope: .ts/.tsx under src/ or server/src/ only. Exit 2 on a test failure
// (output tail on stderr), 0 otherwise. Opt out with HARNESS_TEST_ON_EDIT=0.

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const TIMEOUT_MS = 120_000;
const MAX_TAIL_LINES = 60;
const CODE_FILE = /\.(ts|tsx)$/;

const defaultRunner = (cmd, args, opts) => spawnSync(cmd, args, opts);

export function run({
  input,
  env = process.env,
  cwd = process.cwd(),
  runner = defaultRunner,
}) {
  if (env.HARNESS_TEST_ON_EDIT === "0") return { code: 0, stderr: "" };
  const filePath = input?.tool_input?.file_path;
  if (!filePath || !CODE_FILE.test(filePath)) return { code: 0, stderr: "" };

  const root = env.CLAUDE_PROJECT_DIR || cwd;
  const rel = relative(root, resolve(root, filePath)).split(sep).join("/");
  const inServer = rel.startsWith("server/src/");
  if (!inServer && !rel.startsWith("src/")) return { code: 0, stderr: "" };

  const runCwd = inServer ? resolve(root, "server") : root;
  const target = inServer ? rel.slice("server/".length) : rel;
  const r = runner(
    "npx",
    ["vitest", "related", target, "--run", "--passWithNoTests"],
    {
      cwd: runCwd,
      env: { ...env, CI: "true" },
      encoding: "utf8",
      timeout: TIMEOUT_MS,
    },
  );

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
    stderr: `test-on-edit: related tests failed for ${rel}\n${tail}\n`,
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
