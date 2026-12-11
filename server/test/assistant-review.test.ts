import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildWeeklyReview,
  recordBenchRun,
  REVIEW_WINDOW_MS,
} from "../src/assistant/review.ts";
import type { BenchReport } from "../src/assistant/bench/types.ts";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase, type Db } from "../src/db/open.ts";

const NOW = Date.UTC(2026, 11, 9);
const open: { db: Db; dir: string }[] = [];
afterEach(() => {
  while (open.length) {
    const { db, dir } = open.pop()!;
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
function fresh(): Db {
  const dir = mkdtempSync(join(tmpdir(), "assistant-review-"));
  const db = openDatabase(join(dir, "crm.db"));
  open.push({ db, dir });
  migrate(db);
  return db;
}

function action(db: Db, createdAt: number, status: string, summary: string) {
  db.prepare(
    `insert into pending_actions (created_at, requester, principal_json, method, url, summary, status, expires_at)
     values (?, 'token:1', '{}', 'POST', '/api/contacts', ?, ?, ?)`,
  ).run(createdAt, summary, status, createdAt + 1000);
}

/** A bench report with one rate per class; `find` is the class under test. */
function report(findRate: number, ok = findRate >= 0.9): BenchReport {
  const classes = (
    ["find", "summarise", "draft_note", "create_task", "held_write"] as const
  ).map((taskClass) => ({
    taskClass,
    total: 10,
    passed: taskClass === "find" ? Math.round(findRate * 10) : 10,
    rate: taskClass === "find" ? findRate : 1,
    threshold: 0.9,
    ok: true,
  }));
  return { classes, results: [], ok } as unknown as BenchReport;
}

describe("weekly review of assistant actions", () => {
  it("lists only last week's held actions and flags the refused ones", () => {
    // Arrange
    const db = fresh();
    action(db, NOW - 1000, "pending", "Create task for Camille Martin");
    action(db, NOW - 2000, "rejected", "Send note to Camille Martin");
    action(db, NOW - REVIEW_WINDOW_MS - 5000, "rejected", "Too old");

    // Act
    const review = buildWeeklyReview(db, NOW);

    // Assert
    expect(review.held.map((a) => a.summary)).toEqual([
      "Create task for Camille Martin",
      "Send note to Camille Martin",
    ]);
    expect(review.refused.map((a) => a.status)).toEqual(["rejected"]);
  });

  it("reports no bench check when fewer than two runs are recorded", () => {
    // Arrange
    const db = fresh();
    recordBenchRun(db, report(0.95), NOW - 1000);

    // Act
    const { bench } = buildWeeklyReview(db, NOW);

    // Assert
    expect(bench.recorded).toBe(1);
    expect(bench.previous).toBeNull();
    expect(bench.flagged).toBe(false);
  });

  it("flags a class whose score dropped against the previous recorded run", () => {
    // Arrange
    const db = fresh();
    recordBenchRun(db, report(0.95), NOW - 2000);
    recordBenchRun(db, report(0.8, false), NOW - 1000);

    // Act
    const { bench } = buildWeeklyReview(db, NOW);

    // Assert
    expect(bench.flagged).toBe(true);
    expect(bench.drops).toEqual([
      { taskClass: "find", previousRate: 0.95, currentRate: 0.8 },
    ]);
  });

  it("does not flag a run whose scores held or rose", () => {
    // Arrange
    const db = fresh();
    recordBenchRun(db, report(0.9), NOW - 2000);
    recordBenchRun(db, report(1), NOW - 1000);

    // Act
    const { bench } = buildWeeklyReview(db, NOW);

    // Assert
    expect(bench.flagged).toBe(false);
    expect(bench.drops).toEqual([]);
  });
});
