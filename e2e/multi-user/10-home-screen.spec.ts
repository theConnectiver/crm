import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { baseUrl, freshAddress, sessionCookies } from "./support.ts";

// The start page (UX-Home): no installation assistant, the user's tasks, the
// latest activity and shortcuts that all reach a working route. Signed in as
// root through the session the global setup stored.

let context: BrowserContext;
let page: Page;

test.beforeAll(async ({ browser }) => {
  context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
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
  page = await context.newPage();
});

test.afterAll(async () => {
  await context.close();
});

test("the start page loads clean, without installation assistant", async () => {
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
  await page.goto("/#/");
  await expect(
    page.getByRole("heading", { name: "Accueil", level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Mes prochaines tâches" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Dernière activité" }),
  ).toBeVisible();
  const text = (await page.locator("body").textContent()) ?? "";
  expect(text).not.toContain("Installer Atomic CRM");
  expect(text).not.toContain("Et ensuite ?");
  expect(text).not.toContain("undefined");
  await page.waitForLoadState("networkidle");
  expect(problems).toEqual([]);
});

test("every shortcut opens a screen that is not the not-found page", async () => {
  await page.goto("/#/");
  const shortcuts = page.getByTestId("home-shortcuts").getByRole("link");
  const hrefs = await shortcuts.evaluateAll((links) =>
    links.map((link) => link.getAttribute("href")),
  );
  expect(hrefs.length).toBeGreaterThan(0);
  for (const href of hrefs) {
    await page.goto(`/#${href}`);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await expect(page.locator("body")).not.toContainText("Page introuvable");
  }
});
