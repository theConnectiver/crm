import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { baseUrl, freshAddress, sessionCookies } from "./support.ts";

// The Appareils screen (UX-Devices), through the page on a phone-sized screen:
// the tabs are reachable, an app password secret is shown once, revoking works
// and the old /calendar-feed address lands on the calendar subscription tab.
// The page reuses the session the global setup stored for A: the image limits
// logins per account, and the login page itself is covered by 01-login.

test.describe.configure({ mode: "serial" });

let context: BrowserContext;
let page: Page;

test.beforeAll(async ({ browser }) => {
  context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    extraHTTPHeaders: { "x-forwarded-for": freshAddress() },
  });
  const [name, ...value] = sessionCookies().a.split("=");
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
  page = await context.newPage();
});

test.afterAll(async () => {
  await context.close();
});

test("the three tabs are reachable at 390 px without a horizontal page scroll", async () => {
  await page.goto("/#/devices");
  await expect(
    page.getByRole("heading", { name: "Appareils", level: 1 }),
  ).toBeVisible();

  for (const tab of [
    "Mots de passe d'application",
    "Abonnement à l'agenda",
    "Guide Apple",
  ]) {
    await page.getByRole("tab", { name: tab }).click();
    await expect(page.getByRole("tab", { name: tab })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  }

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("the guide gives the address the browser is on, not a fixed one", async () => {
  await page.goto("/#/devices");
  await page.getByRole("tab", { name: "Guide Apple" }).click();
  const host = new URL(baseUrl).host;
  await expect(page.getByText(`${host}/dav/cal`)).toBeVisible();
  await expect(page.getByText("crm.cosmohpi.com")).toHaveCount(0);
});

test("the secret is shown once, then the device can be revoked", async () => {
  await page.goto("/#/devices");
  await page.getByRole("tab", { name: "Mots de passe d'application" }).click();
  await page.getByLabel("Nom de l'appareil").fill("Téléphone de test");
  await page
    .getByRole("button", { name: "Créer le mot de passe d'application" })
    .click();

  const secret = page.getByTestId("app-secret");
  await expect(secret).toBeVisible();
  expect((await secret.textContent())!.length).toBeGreaterThan(8);

  // Reloaded: the list names the device, the secret is gone.
  await page.reload();
  await page.getByRole("tab", { name: "Mots de passe d'application" }).click();
  await expect(page.getByText("Téléphone de test")).toBeVisible();
  await expect(page.getByTestId("app-secret")).toHaveCount(0);

  await page
    .getByRole("button", { name: "Révoquer Téléphone de test" })
    .click();
  await expect(page.getByText("Téléphone de test")).toHaveCount(0);
  await expect(
    page.getByText("Aucun mot de passe d'application."),
  ).toBeVisible();
});

test("/calendar-feed redirects to the calendar subscription tab", async () => {
  await page.goto("/#/calendar-feed");
  await expect(page).toHaveURL(/#\/devices\?tab=ics$/);
  await expect(
    page.getByRole("tab", { name: "Abonnement à l'agenda" }),
  ).toHaveAttribute("aria-selected", "true");
});
