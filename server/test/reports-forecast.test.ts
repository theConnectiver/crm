import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type { Db } from "../src/db/open.ts";
import { makeApp } from "./helpers.ts";

let app: FastifyInstance;
let db: Db;
beforeEach(async () => {
  ({ app, db } = await makeApp());
  const insert = db.prepare(
    "insert into deals (name, stage, amount, expected_closing_date, archived_at) values (?, ?, ?, ?, ?)",
  );
  insert.run("A", "opportunity", 1000, "2026-01-15", null);
  insert.run("B", "opportunity", 500, "2026-02-10", null);
  insert.run("C", "proposal-sent", 2000, "2026-02-20", null);
  insert.run("D", "in-negociation", 1000, "2026-04-01", null);
  insert.run("E", "won", 300, "2026-04-30", null);
  insert.run("F", "lost", 900, "2026-01-02", null);
  insert.run("G", "opportunity", 700, null, null);
  insert.run("H", "opportunity", 9999, "2026-01-20", "2026-01-21");
});
afterEach(async () => {
  await app.close();
  db.close();
});

const forecast = async (group?: string) => {
  const res = await app.inject({
    method: "GET",
    url: `/api/reports/forecast${group ? `?group=${group}` : ""}`,
  });
  expect(res.statusCode).toBe(200);
  return res.json() as {
    byStage: {
      stage: string;
      count: number;
      amount: number;
      weighted: number;
    }[];
    byPeriod: { period: string; weighted: number }[];
    cells: { period: string; stage: string; weighted: number }[];
    total: { count: number; amount: number; weighted: number };
  };
};

describe("GET /api/reports/forecast", () => {
  it("weights each stage by its probability and ignores archived deals", async () => {
    const f = await forecast();
    const stage = (s: string) => f.byStage.find((r) => r.stage === s);
    expect(stage("opportunity")).toMatchObject({
      count: 3,
      amount: 2200,
      weighted: 440,
    });
    expect(stage("proposal-sent")?.weighted).toBe(1000);
    expect(stage("in-negociation")?.weighted).toBe(800);
    expect(stage("won")?.weighted).toBe(300);
    expect(stage("lost")?.weighted).toBe(0);
    expect(f.total).toEqual({ count: 7, amount: 6400, weighted: 2540 });
  });

  it("groups by month, with undated deals under none", async () => {
    const f = await forecast("month");
    expect(f.byPeriod.map((p) => [p.period, p.weighted])).toEqual([
      ["2026-01", 200],
      ["2026-02", 1100],
      ["2026-04", 1100],
      ["none", 140],
    ]);
    expect(
      f.cells.find((c) => c.period === "2026-02" && c.stage === "proposal-sent")
        ?.weighted,
    ).toBe(1000);
  });

  it("groups by quarter", async () => {
    const f = await forecast("quarter");
    expect(f.byPeriod.map((p) => [p.period, p.weighted])).toEqual([
      ["2026-Q1", 1300],
      ["2026-Q2", 1100],
      ["none", 140],
    ]);
  });

  it("rejects an unknown grouping", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/reports/forecast?group=year",
    });
    expect(res.statusCode).toBe(400);
  });
});
