export const PERF_BUDGETS = { LCP_MS: 2500, INP_MS: 200 } as const;

export type PerfMeasures = { lcpMs: number; inpMs: number };

export type BudgetBreach = {
  metric: "LCP" | "INP";
  measured: number;
  budget: number;
};

export function findBudgetBreaches(measures: PerfMeasures): BudgetBreach[] {
  const breaches: BudgetBreach[] = [];
  if (measures.lcpMs > PERF_BUDGETS.LCP_MS) {
    breaches.push({
      metric: "LCP",
      measured: measures.lcpMs,
      budget: PERF_BUDGETS.LCP_MS,
    });
  }
  if (measures.inpMs > PERF_BUDGETS.INP_MS) {
    breaches.push({
      metric: "INP",
      measured: measures.inpMs,
      budget: PERF_BUDGETS.INP_MS,
    });
  }
  return breaches;
}

export function formatMeasures(measures: PerfMeasures): string {
  return [
    `LCP: ${measures.lcpMs} ms (budget ${PERF_BUDGETS.LCP_MS} ms)`,
    `INP: ${measures.inpMs} ms (budget ${PERF_BUDGETS.INP_MS} ms)`,
  ].join("\n");
}
