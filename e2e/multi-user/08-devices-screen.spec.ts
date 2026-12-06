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
  await page
    .getByRole("button", { name: "Créer le mot de passe d'application" })
    .click();
  await page.getByLabel("Nom de l'appareil").fill("Téléphone de test");
  await page.getByRole("button", { name: "Créer", exact: true }).click();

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

for (const width of [360, 390, 430]) {
  test(`the guide copies a value and its targets are 44 px at ${width} px`, async () => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"], {
      origin: new URL(baseUrl).origin,
    });
    await page.setViewportSize({ width, height: 844 });
    try {
      await page.goto("/#/devices");
      await page.getByRole("tab", { name: "Guide Apple" }).click();

      const copyIcons = page.locator('button[data-action="copy"]');
      await expect(copyIcons.first()).toBeVisible();
      const sizes = await copyIcons.evaluateAll((els) =>
        els.map((el) => {
          const box = el.getBoundingClientRect();
          return { width: box.width, height: box.height };
        }),
      );
      expect(sizes.length).toBeGreaterThan(2);
      for (const size of sizes) {
        expect(size.width).toBeGreaterThanOrEqual(44);
        expect(size.height).toBeGreaterThanOrEqual(44);
      }
      for (const name of ["iPhone", "Android"]) {
        const box = await page.getByRole("radio", { name }).boundingBox();
        expect(box!.height).toBeGreaterThanOrEqual(44);
      }

      await page.getByRole("radio", { name: "Android" }).click();
      await expect(page.getByText("Adresse de base")).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "iPhone et iPad" }),
      ).toHaveCount(0);

      await page
        .getByRole("button", { name: "Copier : Calendrier (CalDAV)" })
        .click();
      await expect(
        page.locator("[data-sonner-toast]").getByText("Copié"),
      ).toBeVisible();
      const pasted = await page.evaluate(() => navigator.clipboard.readText());
      expect(pasted).toBe(`${new URL(baseUrl).host}/dav/cal`);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    } finally {
      await page.setViewportSize({ width: 390, height: 844 });
    }
  });

  test(`the password sheet opens from the plus at ${width} px`, async () => {
    await page.setViewportSize({ width, height: 844 });
    try {
      await page.goto("/#/devices");
      await page
        .getByRole("tab", { name: "Mots de passe d'application" })
        .click();
      const plus = page.getByRole("button", {
        name: "Créer le mot de passe d'application",
      });
      const plusBox = await plus.boundingBox();
      expect(plusBox!.width).toBeGreaterThanOrEqual(44);
      expect(plusBox!.height).toBeGreaterThanOrEqual(44);
      await expect(page.getByLabel("Nom de l'appareil")).toHaveCount(0);

      await plus.click();
      const sheet = page.locator("[data-slot=drawer-popup]");
      await expect(sheet).toBeVisible();
      await expect(sheet.getByLabel("Nom de l'appareil")).toBeFocused();
      const submit = sheet.getByRole("button", { name: "Créer", exact: true });
      await expect
        .poll(async () => {
          const box = await submit.boundingBox();
          return box !== null && box.y + box.height <= 844 && box.height >= 44;
        })
        .toBe(true);

      await submit.click();
      await expect(
        page.getByText("Saisissez un nom d'appareil."),
      ).toBeVisible();
    } finally {
      await page.setViewportSize({ width: 390, height: 844 });
    }
  });
}

test("a load failure shows an error with a retry that loads the list again", async () => {
  await page.route("**/api/phones/account", (route) =>
    route.fulfill({ status: 500, contentType: "application/json", body: "{}" }),
  );
  await page.goto("/#/devices?tab=passwords");
  await page.reload();
  await expect(
    page.getByText("Impossible de charger les données"),
  ).toBeVisible();

  await page.unroute("**/api/phones/account");
  await page.getByRole("button", { name: "Réessayer" }).click();
  await expect(page.getByText("Mots de passe actifs")).toBeVisible();
  await expect(page.getByText("Impossible de charger les données")).toHaveCount(
    0,
  );
});
