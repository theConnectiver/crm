import { expect, test } from "@playwright/test";
import { freshAddress } from "./support.ts";
import { LOGIN_URL } from "./ui.ts";

// UX-Login: the login screen in the Atomail language. One screen, brand
// "Cosmo", no sign-up, no recovery, no OAuth consent.

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": freshAddress() });
});

test("the login screen loads clean: no console error, page error, CSP violation or failed response", async ({
  page,
}) => {
  const problems: string[] = [];
  page.on(
    "console",
    (m) => m.type() === "error" && problems.push(`console: ${m.text()}`),
  );
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on(
    "response",
    (r) => r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`),
  );
  await page.addInitScript(() =>
    document.addEventListener("securitypolicyviolation", (e) =>
      console.error(`csp: ${e.violatedDirective} ${e.blockedURI}`),
    ),
  );
  await page.goto(LOGIN_URL);
  await expect(
    page.getByRole("heading", { name: "COSMO CRM", level: 1 }),
  ).toBeVisible();
  await expect(page.getByLabel("Adresse e-mail")).toBeVisible();
  await expect(page.getByLabel("Mot de passe", { exact: true })).toBeVisible();
  await expect(
    page.getByLabel("Code de l'application d'authentification"),
  ).toHaveCount(0);
  await page.waitForLoadState("networkidle");
  expect(problems).toEqual([]);
});

test("the screen offers no link to sign up, recover a password or consent", async ({
  page,
}) => {
  await page.goto(LOGIN_URL);
  await expect(page.getByLabel("Adresse e-mail")).toBeVisible();
  await expect(page.getByRole("link")).toHaveCount(0);
  for (const path of ["sign-up", "forgot-password", "oauth/consent"]) {
    await page.goto(`/#/${path}`);
    await expect(page.getByLabel("Adresse e-mail")).toBeVisible();
    await expect(page.getByLabel("Nom")).toHaveCount(0);
  }
});
