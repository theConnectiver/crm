import { expect, test } from "@playwright/test";
import { freshAddress } from "./support.ts";
import { LOGIN_URL } from "./ui.ts";

// LOGIN-brand: the login page carries the Cosmo brand (mascot, name, tagline,
// night-sky zone) and stays usable on a phone. No horizontal scroll, the
// button within the first screen at 360 x 740, resources from the same origin.

const SIZES = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
  { width: 360, height: 740 },
] as const;

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": freshAddress() });
});

for (const { width, height } of SIZES) {
  test(`the brand shows at ${width} x ${height}: mascot, name, tagline, no horizontal scroll`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto(LOGIN_URL);
    await expect(page.getByLabel("Adresse e-mail")).toBeVisible();
    await expect(page.getByTestId("login-mascot")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "COSMO CRM", level: 1 }),
    ).toBeVisible();
    await expect(
      page.getByText("Contacts, messages et agenda, au même endroit."),
    ).toBeVisible();
    const overflow = await page.evaluate(() => ({
      page:
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
      body: document.body.scrollWidth - document.body.clientWidth,
    }));
    expect(overflow).toEqual({ page: 0, body: 0 });
  });
}

test("at 360 x 740 the sign-in button is visible without scrolling", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto(LOGIN_URL);
  const button = page.getByRole("button", { name: "Se connecter" });
  await expect(button).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test("the page loads only from its own origin and breaks no style rule of the CSP", async ({
  page,
  baseURL,
}) => {
  const foreign: string[] = [];
  const violations: string[] = [];
  page.on("request", (r) => {
    const url = r.url();
    if (!url.startsWith("data:") && new URL(url).origin !== baseURL) {
      foreign.push(url);
    }
  });
  page.on(
    "console",
    (m) =>
      /Content Security Policy|csp:/i.test(m.text()) &&
      violations.push(m.text()),
  );
  await page.addInitScript(() =>
    document.addEventListener("securitypolicyviolation", (e) =>
      console.error(`csp: ${e.violatedDirective} ${e.blockedURI}`),
    ),
  );
  await page.goto(LOGIN_URL);
  await expect(page.getByTestId("login-mascot")).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(foreign).toEqual([]);
  expect(violations).toEqual([]);
});
