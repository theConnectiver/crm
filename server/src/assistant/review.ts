// Weekly review (AI-7): last week's held and refused actions, and a bench
// regression check against the previous recorded run. Super-admin only.
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import type { Db } from "../db/open.ts";
import type { BenchReport } from "./bench/types.ts";

const actionOut = z.object({
  id: z.number().int(),
  createdAt: z.number().int(),
  method: z.string(),
  url: z.string(),
  summary: z.string(),
  status: z.string(),
  assistantTaskId: z.number().int().nullable(),
});
const reviewOut = z.object({
  from: z.number().int(),
  to: z.number().int(),
  held: z.array(actionOut),
  refused: z.array(actionOut),
  bench: z.object({
    recorded: z.number().int(),
    current: z
      .object({ recordedAt: z.number().int(), ok: z.boolean() })
      .nullable(),
    previous: z
      .object({ recordedAt: z.number().int(), ok: z.boolean() })
      .nullable(),
    drops: z.array(
      z.object({
        taskClass: z.string(),
        previousRate: z.number(),
        currentRate: z.number(),
      }),
    ),
    flagged: z.boolean(),
  }),
});

export const REVIEW_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
/** Refused = rejected by a person, or expired without a decision. */
const REFUSED = ["rejected", "expired"];

export type ReviewedAction = {
  id: number;
  createdAt: number;
  method: string;
  url: string;
  summary: string;
  status: string;
  assistantTaskId: number | null;
};

export type BenchDrop = {
  taskClass: string;
  previousRate: number;
  currentRate: number;
};

export type BenchCheck = {
  recorded: number;
  current: { recordedAt: number; ok: boolean } | null;
  previous: { recordedAt: number; ok: boolean } | null;
  drops: BenchDrop[];
  flagged: boolean;
};

export type WeeklyReview = {
  from: number;
  to: number;
  held: ReviewedAction[];
  refused: ReviewedAction[];
  bench: BenchCheck;
};

type ClassRate = { taskClass: string; rate: number; ok: boolean };

/** Stores the scores of one bench run (no case text, no mail). */
export function recordBenchRun(db: Db, report: BenchReport, now: number): void {
  const classes: ClassRate[] = report.classes.map((c) => ({
    taskClass: c.taskClass,
    rate: c.rate,
    ok: c.ok,
  }));
  db.prepare(
    "insert into assistant_bench_runs (recorded_at, ok, classes_json) values (?, ?, ?)",
  ).run(now, report.ok ? 1 : 0, JSON.stringify(classes));
}

function benchCheck(db: Db): BenchCheck {
  const rows = db
    .prepare(
      "select recorded_at, ok, classes_json from assistant_bench_runs order by recorded_at desc, id desc limit 2",
    )
    .all() as { recorded_at: number; ok: number; classes_json: string }[];
  const [cur, prev] = rows;
  const total = (
    db.prepare("select count(*) as n from assistant_bench_runs").get() as {
      n: number;
    }
  ).n;
  if (!cur || !prev) {
    return {
      recorded: total,
      current: cur ? { recordedAt: cur.recorded_at, ok: cur.ok === 1 } : null,
      previous: null,
      drops: [],
      flagged: false,
    };
  }
  const curClasses = JSON.parse(cur.classes_json) as ClassRate[];
  const prevClasses = JSON.parse(prev.classes_json) as ClassRate[];
  const drops: BenchDrop[] = [];
  for (const c of curClasses) {
    const before = prevClasses.find((p) => p.taskClass === c.taskClass);
    if (before && c.rate < before.rate)
      drops.push({
        taskClass: c.taskClass,
        previousRate: before.rate,
        currentRate: c.rate,
      });
  }
  const failedNow = cur.ok === 0 && prev.ok === 1;
  return {
    recorded: total,
    current: { recordedAt: cur.recorded_at, ok: cur.ok === 1 },
    previous: { recordedAt: prev.recorded_at, ok: prev.ok === 1 },
    drops,
    flagged: drops.length > 0 || failedNow,
  };
}

/** Builds the review of the seven days ending at `now`. Read-only. */
export function buildWeeklyReview(db: Db, now: number): WeeklyReview {
  const from = now - REVIEW_WINDOW_MS;
  const rows = db
    .prepare(
      `select id, created_at, method, url, summary, status, assistant_task_id
       from pending_actions where created_at >= ? and created_at <= ?
       order by created_at desc, id desc`,
    )
    .all(from, now) as {
    id: number;
    created_at: number;
    method: string;
    url: string;
    summary: string;
    status: string;
    assistant_task_id: number | null;
  }[];
  const actions: ReviewedAction[] = rows.map((r) => ({
    id: r.id,
    createdAt: r.created_at,
    method: r.method,
    url: r.url,
    summary: r.summary,
    status: r.status,
    assistantTaskId: r.assistant_task_id,
  }));
  return {
    from,
    to: now,
    held: actions,
    refused: actions.filter((a) => REFUSED.includes(a.status)),
    bench: benchCheck(db),
  };
}

export async function assistantReviewRoutes(
  app: FastifyInstance,
  deps: { db: Db; now?: () => number },
): Promise<void> {
  // Held and refused actions of every account: the super-admin's session only.
  applyPolicy(app, "super-admin-session");
  const now = deps.now ?? Date.now;
  const r = app.withTypeProvider<ZodTypeProvider>();
  r.get(
    "/api/admin/assistant/weekly-review",
    {
      schema: {
        tags: ["admin"],
        summary:
          "Weekly review of held and refused assistant actions, with the bench check",
        response: { 200: reviewOut },
      },
    },
    async () => buildWeeklyReview(deps.db, now()),
  );
}
