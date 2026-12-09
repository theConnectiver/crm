import {
  createHttpClient,
  type HttpClient,
} from "../providers/http/httpClient";

export const PERIOD_GROUPS = ["month", "quarter"] as const;
export type PeriodGroup = (typeof PERIOD_GROUPS)[number];

type Totals = { count: number; amount: number; weighted: number };
export type StageRow = Totals & { stage: string; probability: number };
export type PeriodRow = Totals & { period: string };
export type Forecast = {
  group: PeriodGroup;
  byStage: StageRow[];
  byPeriod: PeriodRow[];
  total: Totals;
};

/** Client of `GET /api/reports/forecast`. */
export const createReportsApi = (client: HttpClient = createHttpClient()) => ({
  async forecast(group: PeriodGroup): Promise<Forecast> {
    return (
      await client.request<Forecast>(`/api/reports/forecast?group=${group}`)
    ).data;
  },
});

export type ReportsApi = ReturnType<typeof createReportsApi>;
