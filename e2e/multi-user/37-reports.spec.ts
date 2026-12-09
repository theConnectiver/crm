import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { actors, baseUrl, freshAddress, sessionCookies } from "./support.ts";

// CRM-1: the forecast screen weights open deals by stage probability, and the
// CSV export carries the same figures. The deals sit in a closing month no
// other spec uses, so the period row is ours alone.

const root = actors().root;

test.beforeAll(async () => {
  for (const [name, stage, amount] of [
    ["Prévision A", "opportunity", 1000],
    ["Prévision B", "proposal-sent", 2000],
  ] as const) {
    await root.post("/api/deals", {
      name,
      stage,
      amount,
      index: 0,
      expected_closing_date: "2031-03-15",
    });
  }
});

test("shows the weighted forecast and exports the same figures", async ({
  browser,
}) => {
  const context = await browser.newContext({
    locale: "fr-FR",
    acceptDownloads: true,
    extraHTTPHeaders: { "x-forwarded-for": freshAddress() },
  });
  const [name, ...value] = sessionCookies().root.split("=");
  await context.addCookies([
    {
      name,
      value: value.join("="),
      domain: new URL(baseUrl).hostname,
      path: "/",
      secure: true,
      httpOnly: true,
      sameSite: "Strict",
    },
  ]);
  const page = await context.newPage();
  await page.goto(`${baseUrl}/#/reports`);

  // 1000 x 20 % + 2000 x 50 % = 1 200 EUR in March 2031.
  const row = page
    .getByTestId("forecast-by-period")
    .getByRole("row")
    .filter({ hasText: "2031 03" });
  await expect(row).toContainText("3 000,00 €");
  await expect(row).toContainText("1 200,00 €");

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Exporter en CSV" }).click();
  const csv = readFileSync(await (await download).path(), "utf8");
  expect(csv).toContain("2031 03,2,3000,,1200");
  await context.close();
});
