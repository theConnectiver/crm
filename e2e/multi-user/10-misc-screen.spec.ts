import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { baseUrl, freshAddress, sessionCookies } from "./support.ts";

// The miscellaneous screens (UX-Misc), through the page signed in as the
// super-admin: the import page has no English label, an unknown route shows
// the French not-found page with a way back, and both load clean.

test.describe.configure({ mode: "serial" });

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

const watchProblems = async (p: Page) => {
  const problems: string[] = [];
  p.on(
    "console",
    (m) => m.type() === "error" && problems.push(`console: ${m.text()}`),
  );
  p.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  p.on(
    "response",
    (r) => r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`),
  );
  await p.addInitScript(() =>
    document.addEventListener("securitypolicyviolation", (e) =>
      console.error(`csp: ${e.violatedDirective} ${e.blockedURI}`),
    ),
  );
  return problems;
};

test("the import page has no English label and loads clean", async () => {
  const problems = await watchProblems(page);
  await page.goto("/#/import");
  await expect(page.getByText("Importer depuis un fichier JSON")).toBeVisible();
  await expect(page.getByRole("button", { name: "Importer" })).toBeVisible();
  await expect(page.getByText("fichier d'exemple")).toBeVisible();
  await page.waitForLoadState("networkidle");
  const text = await page.locator("body").innerText();
  for (const english of [
    /Import another/i,
    /Unable to import/i,
    /Drop a file/i,
    /sample\.json/i,
    /Choose a file/i,
  ]) {
    expect(text).not.toMatch(english);
  }
  expect(problems).toEqual([]);
});

test("an unknown route shows the French not-found page with a way back", async () => {
  const problems = await watchProblems(page);
  await page.goto("/#/cette-page-n-existe-pas");
  await expect(
    page.getByRole("heading", { name: "Page introuvable", level: 1 }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Retour à l'accueil" }).click();
  await expect(page).toHaveURL(/#\/$/);
  await page.waitForLoadState("networkidle");
  expect(problems).toEqual([]);
});
