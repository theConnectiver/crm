import { describe, expect, it } from "vitest";

import { forecastCsv } from "./forecastCsv";
import type { Forecast } from "./reportsApi";

const forecast: Forecast = {
  group: "quarter",
  byStage: [
    {
      stage: "opportunity",
      probability: 0.2,
      count: 2,
      amount: 1500,
      weighted: 300,
    },
    { stage: "won", probability: 1, count: 1, amount: 300, weighted: 300 },
  ],
  byPeriod: [
    { period: "2026-Q1", count: 2, amount: 1500, weighted: 300 },
    { period: "none", count: 1, amount: 300, weighted: 300 },
  ],
  total: { count: 3, amount: 1800, weighted: 600 },
};

describe("forecastCsv", () => {
  it("lists the stage rows, the period rows and the total as the screen shows them", () => {
    const csv = forecastCsv(forecast, {
      stage: (v) => (v === "won" ? "Gagné, signé" : "Opportunité"),
      period: (v) => (v === "none" ? "Sans date" : v.replace("-", " ")),
      headers: ["Libellé", "Affaires", "Montant", "Probabilité", "Prévision"],
      total: "Total",
    });
    expect(csv.split("\n")).toEqual([
      "Libellé,Affaires,Montant,Probabilité,Prévision",
      "Opportunité,2,1500,0.2,300",
      '"Gagné, signé",1,300,1,300',
      "",
      "Libellé,Affaires,Montant,,Prévision",
      "2026 Q1,2,1500,,300",
      "Sans date,1,300,,300",
      "Total,3,1800,,600",
    ]);
  });
});
