import { describe, expect, it } from "vitest";
import { createPushScheduler } from "../src/push/scheduler.ts";
import type { PushTrigger as Trigger } from "../src/push/triggers/types.ts";

describe("push scheduler", () => {
  it("keeps running other triggers when one throws, and tries it again", async () => {
    const runs: string[] = [];
    let failing = true;
    const triggers: Trigger[] = [
      {
        name: "bad",
        intervalMs: 1000,
        async run() {
          runs.push("bad");
          if (failing) throw new Error("boom");
        },
      },
      {
        name: "good",
        intervalMs: 1000,
        async run() {
          runs.push("good");
        },
      },
    ];
    const warnings: string[] = [];
    const scheduler = createPushScheduler({
      triggers,
      log: { warn: (m) => warnings.push(m) },
    });

    await scheduler.tick();
    failing = false;
    await scheduler.tick();

    expect(runs.sort()).toEqual(["bad", "bad", "good", "good"]);
    expect(warnings).toEqual(["push: trigger bad failed (Error)"]);
  });

  it("runs each trigger at start and on its own interval until stopped", async () => {
    const timers: { fn: () => void; ms: number; stopped: boolean }[] = [];
    const seen: string[] = [];
    const scheduler = createPushScheduler({
      now: () => Date.parse("2026-12-02T10:00:00Z"),
      schedule: (fn, ms) => {
        const timer = { fn, ms, stopped: false };
        timers.push(timer);
        return () => {
          timer.stopped = true;
        };
      },
      triggers: [
        {
          name: "fast",
          intervalMs: 60_000,
          async run(now) {
            seen.push(`fast ${now.toISOString()}`);
          },
        },
        {
          name: "slow",
          intervalMs: 3_600_000,
          async run() {
            seen.push("slow");
          },
        },
      ],
    });

    scheduler.start();
    timers[0]?.fn();
    await scheduler.stop();

    expect(timers.map((t) => t.ms)).toEqual([60_000, 3_600_000]);
    expect(timers.every((t) => t.stopped)).toBe(true);
    expect(seen).toContain("fast 2026-12-02T10:00:00.000Z");
    expect(seen.filter((s) => s === "slow")).toHaveLength(1);
  });
});
