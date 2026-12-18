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
  await expect(
    page.getByRole("heading", { name: "Importer des données", level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Importer", exact: true }),
  ).toBeVisible();
  // The JSON import and its sample are hidden when the backend cannot create
  // users (b1a119c): the screen explains the CSV import only.
  await expect(
    page.getByText(
      "Un fichier CSV importe des contacts, des entreprises ou des affaires.",
      { exact: true },
    ),
  ).toBeVisible();
  await page.waitForLoadState("networkidle");
  const text = await page.locator("body").innerText();
  for (const english of [
    /Import another/i,
    /Unable to import/i,
    /Drop a file/i,
    /sample\.json/i,
    /Choose a file/i,
    /uploader/i,
    /commerciaux/i,
  ]) {
    expect(text).not.toMatch(english);
  }
  expect(problems).toEqual([]);
});

for (const width of [360, 390, 430]) {
  test(`the import page previews a dropped CSV at ${width} px`, async () => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/#/import");
    // Crossing the 768 px breakpoint swaps the shell (the sidebar goes, the
    // query client is recreated) and remounts the page, which would drop a
    // file set before it. Upload once the mobile shell is in place.
    await expect(page.locator("aside")).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "Importer des données", level: 1 }),
    ).toBeVisible();
    const csv = ["first_name,last_name"]
      .concat(Array.from({ length: 8 }, (_, i) => `Ada${i + 1},Lovelace`))
      .join("\n");
    await page.locator('input[type="file"]').setInputFiles({
      name: "contacts.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csv),
    });
    await expect(page.getByText(/8 lignes détectées/)).toBeVisible();
    await expect(page.getByText("Ada5", { exact: true })).toBeVisible();
    await expect(page.getByText("Ada6", { exact: true })).toHaveCount(0);
    const button = page.getByRole("button", { name: "Importer", exact: true });
    await expect(button).toBeEnabled();
    const box = await button.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

test("an unknown route shows the French not-found page with a way back", async () => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const problems = await watchProblems(page);
  await page.goto("/#/cette-page-n-existe-pas");
  await expect(
    page.getByRole("heading", { name: "Page introuvable", level: 1 }),
  ).toBeVisible();
  // The not-found page links into the app: Contacts, Affaires and Accueil.
  await page
    .locator("#main-content")
    .getByRole("navigation")
    .getByRole("link", { name: "Accueil", exact: true })
    .click();
  await expect(page).toHaveURL(/#\/$/);
  await page.waitForLoadState("networkidle");
  expect(problems).toEqual([]);
});
