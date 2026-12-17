import { expect, test, type TestInfo } from "@playwright/test";
import { signInThroughPage, mainNav } from "./ui.ts";
import { ACCOUNTS } from "./fixture/accounts.ts";
import { password } from "./support.ts";
import {
  applyMobileThrottling,
  installVitalsCollector,
  readMobileMeasures,
  waitForInteractionEntry,
} from "./perfMobile.ts";
import {
  findBudgetBreaches,
  formatBreaches,
  formatMeasures,
} from "../../src/lib/perfBudget.ts";

test.use({
  viewport: { width: 412, height: 915 },
  isMobile: true,
  hasTouch: true,
  locale: "en-US",
});

test("home page stays within the mobile LCP and INP budgets on slow 4G", async ({
  page,
}, testInfo: TestInfo) => {
  await applyMobileThrottling(page);
  await installVitalsCollector(page);
  await signInThroughPage(
    page,
    ACCOUNTS.find((a) => a.key !== "c")!,
    password,
  );
  await page.goto("/");
  await expect(mainNav(page)).toBeVisible();
  await mainNav(page).getByRole("link").first().tap();
  await waitForInteractionEntry(page);
  const measures = await readMobileMeasures(page);
  await testInfo.attach("perf-measures", {
    body: JSON.stringify(measures),
    contentType: "application/json",
  });
  const breaches = findBudgetBreaches(measures);
  expect(
    breaches,
    `${formatMeasures(measures)}\n${formatBreaches(breaches)}`,
  ).toEqual([]);
});
