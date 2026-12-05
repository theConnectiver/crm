import { expect, test } from "@playwright/test";
import { freshAddress } from "./support.ts";
import { LOGIN_URL } from "./ui.ts";
import {
  PHONE_MAX_WIDTH,
  UI_WIDTHS,
  resolveColour,
  smallTargets,
} from "../support/uiProbe.ts";

// UI-11: login polish and the single-entry rule U-R8, measured in the real
// app at 360, 390, 430 and 1440 px, light and dark.

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": freshAddress() });
});

const SCHEMES = ["light", "dark"] as const;

for (const size of UI_WIDTHS) {
  for (const scheme of SCHEMES) {
    test(`login at ${size.width} px, ${scheme}: single entry, 44 px targets, reveal, error icon, brand focus`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize(size);
      await page.goto(LOGIN_URL);
      await expect(page.getByLabel("Adresse e-mail")).toBeVisible();

      // U-R8: no way to create an account or recover a password from here.
      await expect(page.getByRole("link")).toHaveCount(0);
      await expect(
        page.getByRole("button", {
          name: /créer|inscri|compte|oubli|register|sign.?up|forgot/i,
        }),
      ).toHaveCount(0);

      // Reveal: toggles the field type; the button is named and tooltipped.
      const password = page.getByLabel("Mot de passe", { exact: true });
      await password.fill("a-secret");
      await expect(password).toHaveAttribute("type", "password");
      await page
        .getByRole("button", { name: "Afficher le mot de passe" })
        .click();
      await expect(password).toHaveAttribute("type", "text");
      await page
        .getByRole("button", { name: "Masquer le mot de passe" })
        .click();
      await expect(password).toHaveAttribute("type", "password");

      // Focus ring colour equals the app --brand.
      await page.getByLabel("Adresse e-mail").click();
      const outline = await page
        .getByTestId("login-surface")
        .evaluate((el) => getComputedStyle(el).outlineColor);
      expect(outline).toBe(await resolveColour(page, "var(--brand)"));

      // 44 px targets below 768 px.
      if (size.width <= PHONE_MAX_WIDTH) {
        expect(await smallTargets(page)).toEqual([]);
      }

      // A refused sign-in shows an icon with the message (announced region).
      await page.getByLabel("Adresse e-mail").fill("nobody@example.test");
      await page.getByRole("button", { name: "Se connecter" }).click();
      const alert = page.getByRole("alert");
      await expect(alert).toHaveText("E-mail, mot de passe ou code incorrect.");
      await expect(alert.locator("svg")).toBeVisible();
      await expect(alert).toHaveAttribute("aria-live", "assertive");
    });
  }
}

test("at 360 x 640 the hero is at most 30 % of the height and the button is in view", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto(LOGIN_URL);
  const hero = await page.getByTestId("login-brand").boundingBox();
  expect(hero!.height).toBeLessThanOrEqual(640 * 0.3);
  await expect(
    page.getByRole("button", { name: "Se connecter" }),
  ).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test("no sign-up, register or forgot-password page is served", async ({
  page,
}) => {
  for (const path of ["/signup", "/sign-up", "/register", "/forgot-password"]) {
    const response = await page.request.get(path);
    expect([200, 404], path).toContain(response.status());
    expect(await response.text(), path).not.toMatch(
      /créer un compte|s'inscrire|inscription|mot de passe oublié/i,
    );
  }
});
