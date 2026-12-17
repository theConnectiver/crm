export const PERF_BUDGETS = { LCP_MS: 2500, INP_MS: 200 } as const;

export type PerfMeasures = { lcpMs?: number; inpMs?: number };

export type BudgetBreach = {
  metric: "LCP" | "INP";
  measured: number | null;
  budget: number;
};

export function findBudgetBreaches(measures: PerfMeasures): BudgetBreach[] {
  const breaches: BudgetBreach[] = [];
  if (measures.lcpMs === undefined) {
    breaches.push({
      metric: "LCP",
      measured: null,
      budget: PERF_BUDGETS.LCP_MS,
    });
  } else if (measures.lcpMs > PERF_BUDGETS.LCP_MS) {
    breaches.push({
      metric: "LCP",
      measured: measures.lcpMs,
      budget: PERF_BUDGETS.LCP_MS,
    });
  }
  if (measures.inpMs === undefined) {
    breaches.push({
      metric: "INP",
      measured: null,
      budget: PERF_BUDGETS.INP_MS,
    });
  } else if (measures.inpMs > PERF_BUDGETS.INP_MS) {
    breaches.push({
      metric: "INP",
      measured: measures.inpMs,
      budget: PERF_BUDGETS.INP_MS,
    });
  }
  return breaches;
}

export function formatMeasures(measures: PerfMeasures): string {
  const lcp =
    measures.lcpMs === undefined
      ? `LCP: not measured (budget ${PERF_BUDGETS.LCP_MS} ms)`
      : `LCP: ${measures.lcpMs} ms (budget ${PERF_BUDGETS.LCP_MS} ms)`;
  const inp =
    measures.inpMs === undefined
      ? `INP: not measured (budget ${PERF_BUDGETS.INP_MS} ms)`
      : `INP: ${measures.inpMs} ms (budget ${PERF_BUDGETS.INP_MS} ms)`;
  return [lcp, inp].join("\n");
}

export function formatBreaches(breaches: BudgetBreach[]): string {
  return breaches
    .map((b) =>
      b.measured === null
        ? `${b.metric} not measured`
        : `${b.metric} ${b.measured} ms over budget ${b.budget} ms`,
    )
    .join("\n");
}
