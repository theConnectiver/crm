// Sales forecast (CRM-1): open deals weighted by stage probability, grouped
// by stage and by the period of their expected closing date.

import type { Db } from "../db/open.ts";

export const PERIODS = ["month", "quarter"] as const;
export type Period = (typeof PERIODS)[number];

/** Chance of winning per deal stage value; an unknown stage weighs nothing. */
export const STAGE_PROBABILITY: Readonly<Record<string, number>> = {
  opportunity: 0.2,
  "proposal-sent": 0.5,
  "in-negociation": 0.8,
  won: 1,
  lost: 0,
  delayed: 0.1,
};

/** Period key of deals with no expected closing date. */
export const NO_DATE = "none";

export type Totals = { count: number; amount: number; weighted: number };
export type StageRow = Totals & { stage: string; probability: number };
export type PeriodRow = Totals & { period: string };
export type CellRow = Totals & { period: string; stage: string };
export type Forecast = {
  group: Period;
  byStage: StageRow[];
  byPeriod: PeriodRow[];
  cells: CellRow[];
  total: Totals;
};

/** `2026-03-14` becomes `2026-03` (month) or `2026-Q1` (quarter). */
export function periodOf(date: string | null, group: Period): string {
  const m = /^(\d{4})-(\d{2})/.exec(date ?? "");
  if (!m) return NO_DATE;
  const month = Number(m[2]);
  if (month < 1 || month > 12) return NO_DATE;
  return group === "month"
    ? `${m[1]}-${m[2]}`
    : `${m[1]}-Q${Math.ceil(month / 3)}`;
}

const round = (n: number) => Math.round(n * 100) / 100;
const add = (t: Totals, amount: number, weighted: number) => {
  t.count += 1;
  t.amount += amount;
  t.weighted = round(t.weighted + weighted);
};
const empty = (): Totals => ({ count: 0, amount: 0, weighted: 0 });

export function salesForecast(db: Db, group: Period): Forecast {
  const deals = db
    .prepare(
      "select stage, amount, expected_closing_date as d from deals where archived_at is null",
    )
    .all() as { stage: string; amount: number | null; d: string | null }[];
  const byStage = new Map<string, Totals>();
  const byPeriod = new Map<string, Totals>();
  const cells = new Map<string, CellRow>();
  const total = empty();
  for (const deal of deals) {
    const amount = deal.amount ?? 0;
    const weighted = amount * (STAGE_PROBABILITY[deal.stage] ?? 0);
    const period = periodOf(deal.d, group);
    const key = `${period}\u0000${deal.stage}`;
    add(
      byStage.get(deal.stage) ??
        byStage.set(deal.stage, empty()).get(deal.stage)!,
      amount,
      weighted,
    );
    add(
      byPeriod.get(period) ?? byPeriod.set(period, empty()).get(period)!,
      amount,
      weighted,
    );
    add(
      cells.get(key) ??
        cells.set(key, { period, stage: deal.stage, ...empty() }).get(key)!,
      amount,
      weighted,
    );
    add(total, amount, weighted);
  }
  const byName = (a: string, b: string) => a.localeCompare(b);
  return {
    group,
    byStage: [...byStage]
      .map(([stage, t]) => ({
        stage,
        probability: STAGE_PROBABILITY[stage] ?? 0,
        ...t,
      }))
      .sort((a, b) => byName(a.stage, b.stage)),
    byPeriod: [...byPeriod]
      .map(([period, t]) => ({ period, ...t }))
      .sort((a, b) => byName(a.period, b.period)),
    cells: [...cells.values()].sort(
      (a, b) => byName(a.period, b.period) || byName(a.stage, b.stage),
    ),
    total,
  };
}
