import type { Forecast } from "./reportsApi";

type Labels = {
  stage: (value: string) => string;
  period: (value: string) => string;
  headers: [string, string, string, string, string];
  total: string;
};

const cell = (value: string | number): string => {
  const text = String(value);
  return /[",;\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** The two tables of the screen, row for row: by stage, then by period. */
export const forecastCsv = (forecast: Forecast, labels: Labels): string => {
  const [name, count, amount, probability, weighted] = labels.headers;
  const lines: (string | number)[][] = [
    [name, count, amount, probability, weighted],
    ...forecast.byStage.map((r) => [
      labels.stage(r.stage),
      r.count,
      r.amount,
      r.probability,
      r.weighted,
    ]),
    [],
    [name, count, amount, "", weighted],
    ...forecast.byPeriod.map((r) => [
      labels.period(r.period),
      r.count,
      r.amount,
      "",
      r.weighted,
    ]),
    [
      labels.total,
      forecast.total.count,
      forecast.total.amount,
      "",
      forecast.total.weighted,
    ],
  ];
  return lines.map((l) => l.map(cell).join(",")).join("\n");
};
