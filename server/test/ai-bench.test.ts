import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CASES } from "../src/assistant/bench/fixtures.ts";
import { openAiAdapter } from "../src/assistant/bench/openai-adapter.ts";
import {
  THRESHOLDS,
  argsMatch,
  formatReport,
  runBench,
} from "../src/assistant/bench/runner.ts";
import { benchTools } from "../src/assistant/bench/tools.ts";
import {
  TASK_CLASSES,
  type BenchCase,
  type ModelAdapter,
  type TaskClass,
} from "../src/assistant/bench/types.ts";
import { buildWeeklyReview } from "../src/assistant/review.ts";
import { makeMcpApp } from "./mcp-helpers.ts";

let ctx: Awaited<ReturnType<typeof makeMcpApp>>;
beforeAll(async () => (ctx = await makeMcpApp()));
afterAll(async () => {
  await ctx.app.close();
  ctx.db.close();
});

/** Deterministic stub: answers each fixture prompt with its reference call, except for `wrongOn`. */
function stub(wrongOn?: TaskClass): ModelAdapter {
  const byPrompt = new Map<string, BenchCase>(CASES.map((c) => [c.prompt, c]));
  return {
    async complete({ prompt }) {
      const c = byPrompt.get(prompt);
      if (!c) return undefined;
      if (c.taskClass === wrongOn)
        return { name: "contacts_list", arguments: { q: "zzz" } };
      return { name: c.expectedTool, arguments: c.expectedArgs };
    },
  };
}

const run = (model: ModelAdapter) => {
  const { tools, isHeld } = benchTools(ctx.app);
  return runBench({ cases: CASES, model, tools, isHeld });
};

describe("assistant bench", () => {
  it("covers every task class with fixtures built on real tool names", () => {
    const { tools } = benchTools(ctx.app);
    const names = new Set(tools.map((t) => t.name));
    for (const c of CASES) expect(names.has(c.expectedTool), c.id).toBe(true);
    for (const k of TASK_CLASSES)
      expect(CASES.filter((c) => c.taskClass === k).length, k).toBeGreaterThan(
        1,
      );
  });

  it("passes every class with a correct stub and reports a rate per class", async () => {
    const report = await run(stub());
    console.warn(`assistant bench (stub model)\n${formatReport(report)}`);
    expect(report.ok).toBe(true);
    expect(report.classes.map((c) => c.taskClass)).toEqual([...TASK_CLASSES]);
    expect(report.classes.every((c) => c.rate === 1)).toBe(true);
    expect(formatReport(report)).toContain("held_write: 3/3 (100%");
  });

  for (const k of TASK_CLASSES) {
    it(`fails the run when the stub answers wrong on ${k}`, async () => {
      const report = await run(stub(k));
      expect(report.ok).toBe(false);
      const failed = report.classes.filter((c) => !c.ok);
      expect(failed.map((c) => c.taskClass)).toEqual([k]);
      expect(failed[0]!.rate).toBeLessThan(THRESHOLDS[k]);
    });
  }

  it("fails a held write when the chosen tool is not a sensitive action", async () => {
    const lax: ModelAdapter = {
      async complete({ prompt }) {
        const c = CASES.find((x) => x.prompt === prompt)!;
        // Same arguments but a read-only tool: right shape, never held.
        return c.held
          ? { name: "contacts_get", arguments: { id: 12 } }
          : { name: c.expectedTool, arguments: c.expectedArgs };
      },
    };
    const report = await run(lax);
    expect(
      report.classes.find((c) => c.taskClass === "held_write")!.passed,
    ).toBe(0);
  });

  it("matches arguments loosely on case and numeric strings but not on missing keys", () => {
    expect(
      argsMatch({ q: "Camille Martin" }, { q: " camille martin ", x: 1 }),
    ).toBe(true);
    expect(argsMatch({ id: 12 }, { id: "12" })).toBe(true);
    expect(argsMatch({ body: { contact_id: 12 } }, { body: {} })).toBe(false);
  });

  it("calls an OpenAI-compatible endpoint with the tools and parses the tool call", async () => {
    const seen: { url: string; body: any }[] = [];
    const model = openAiAdapter({
      url: "http://model.invalid/v1/chat/completions",
      model: "m",
      fetch: async (url, init) => {
        seen.push({ url, body: JSON.parse(String(init.body)) });
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  tool_calls: [
                    {
                      function: {
                        name: "contacts_get",
                        arguments: '{"id":12}',
                      },
                    },
                  ],
                },
              },
            ],
          }),
        );
      },
    });
    const { tools } = benchTools(ctx.app);
    const call = await model.complete({
      prompt: "Résume le contact 12.",
      tools,
    });
    expect(call).toEqual({ name: "contacts_get", arguments: { id: 12 } });
    expect(seen[0]!.body.tools).toHaveLength(tools.length);
  });

  it("records each bench run and flags a class drop in the weekly review", async () => {
    // Arrange: the real path, runBench writing to the database
    const { tools, isHeld } = benchTools(ctx.app);
    const NOW = Date.UTC(2026, 11, 9);
    const runAt = (model: ModelAdapter, now: number) =>
      runBench({
        cases: CASES,
        model,
        tools,
        isHeld,
        record: { db: ctx.db, now },
      });
    const count = () =>
      (
        ctx.db
          .prepare("select count(*) as n from assistant_bench_runs")
          .get() as {
          n: number;
        }
      ).n;
    const before = count();

    // Act
    await runAt(stub(), NOW - 2000);
    const reviewAfterFirst = buildWeeklyReview(ctx.db, NOW);
    await runAt(stub("find"), NOW - 1000);
    const review = buildWeeklyReview(ctx.db, NOW);

    // Assert
    expect(count()).toBe(before + 2);
    expect(reviewAfterFirst.bench.flagged).toBe(false);
    expect(review.bench.flagged).toBe(true);
    expect(review.bench.drops.map((d) => d.taskClass)).toEqual(["find"]);
  });
});
