// Tests for test-on-edit.mjs: the runner is injected, vitest is never launched.

import { beforeEach, describe, expect, test } from "vitest";
import { run } from "../test-on-edit.mjs";

const ROOT = "/repo";
let calls;
const makeRunner = (result) => (cmd, args, opts) => {
  calls.push({ cmd, args, opts });
  return result;
};
const edit = (file_path) => ({ tool_input: { file_path } });
const base = { env: { CLAUDE_PROJECT_DIR: ROOT }, exists: () => true };

beforeEach(() => {
  calls = [];
});

describe("test-on-edit", () => {
  test("exits 0 without running tests for a non-code path", () => {
    const r = run({
      ...base,
      input: edit(`${ROOT}/README.md`),
      runner: makeRunner({ status: 1 }),
    });
    expect(r.code).toBe(0);
    expect(calls).toHaveLength(0);
  });

  test("exits 0 without running tests for a ts file outside src/", () => {
    const r = run({
      ...base,
      input: edit(`${ROOT}/scripts/x.ts`),
      runner: makeRunner({ status: 1 }),
    });
    expect(r.code).toBe(0);
    expect(calls).toHaveLength(0);
  });

  test("exits 0 without running tests when opted out", () => {
    const r = run({
      input: edit(`${ROOT}/src/a.ts`),
      env: { CLAUDE_PROJECT_DIR: ROOT, HARNESS_TEST_ON_EDIT: "0" },
      runner: makeRunner({ status: 1 }),
    });
    expect(r.code).toBe(0);
    expect(calls).toHaveLength(0);
  });

  test("exits 2 with the output tail on stderr when colocated tests fail", () => {
    const stdout = Array.from({ length: 100 }, (_, i) => `line ${i}`).join(
      "\n",
    );
    const r = run({
      ...base,
      input: edit(`${ROOT}/src/a.tsx`),
      runner: makeRunner({ status: 1, stdout, stderr: "" }),
    });
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("line 99");
    expect(r.stderr).not.toContain("line 10\n");
    expect(r.stderr.trim().split("\n").length).toBeLessThanOrEqual(62);
  });

  test("runs only the colocated test files and exits 0 when they pass", () => {
    const r = run({
      ...base,
      exists: (p) => p === `${ROOT}/src/a.test.ts`,
      input: edit(`${ROOT}/src/a.ts`),
      runner: makeRunner({ status: 0 }),
    });
    expect(r.code).toBe(0);
    expect(calls[0].args).toEqual([
      "vitest",
      "run",
      "src/a.test.ts",
      "--passWithNoTests",
    ]);
    expect(calls[0].opts.env.CI).toBe("true");
    expect(calls[0].opts.cwd).toBe(ROOT);
    expect(calls[0].opts.timeout).toBe(60_000);
  });

  test("exits 0 without running anything when no colocated test exists", () => {
    const r = run({
      ...base,
      exists: () => false,
      input: edit(`${ROOT}/src/a.ts`),
      runner: makeRunner({ status: 1 }),
    });
    expect(r.code).toBe(0);
    expect(calls).toHaveLength(0);
  });

  test("runs an edited test file itself", () => {
    run({
      ...base,
      input: edit(`${ROOT}/src/a.test.tsx`),
      runner: makeRunner({ status: 0 }),
    });
    expect(calls[0].args).toEqual([
      "vitest",
      "run",
      "src/a.test.tsx",
      "--passWithNoTests",
    ]);
  });

  test("runs server files from server/ with a server-relative path", () => {
    run({
      ...base,
      input: edit(`${ROOT}/server/src/db.ts`),
      runner: makeRunner({ status: 0 }),
    });
    expect(calls[0].opts.cwd).toBe(`${ROOT}/server`);
    expect(calls[0].args).toContain("src/db.test.ts");
  });

  test("warns on stderr and exits 0 when the runner times out", () => {
    const r = run({
      ...base,
      input: edit(`${ROOT}/src/a.ts`),
      runner: makeRunner({ error: new Error("ETIMEDOUT") }),
    });
    expect(r.code).toBe(0);
    expect(r.stderr).toContain("ETIMEDOUT");
  });
});
