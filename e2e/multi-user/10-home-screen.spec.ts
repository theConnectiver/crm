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

// L22 shell (D36-D38): on a phone every link of the start page, the brand link
// and the palette field are at least 44 px, and the palette closes by its
// French label.
for (const [width, height] of [
  [390, 844],
  [360, 780],
] as const) {
  test(`the start page and the palette work with a thumb at ${width} px`, async ({
    browser,
  }) => {
    const phone = await browser.newContext({
      viewport: { width, height },
      extraHTTPHeaders: { "x-forwarded-for": freshAddress() },
    });
    const [name, ...value] = sessionCookies().root.split("=");
    await phone.addCookies([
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
    const p = await phone.newPage();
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
    await p.goto("/#/");
    await expect(
      p.getByRole("heading", { name: "Accueil", level: 1 }),
    ).toBeVisible();
    await p.waitForLoadState("networkidle");

    const small = await p.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("a[href]")]
        .filter(
          (a) =>
            a.getClientRects().length > 0 &&
            !a.matches(".sr-only") &&
            !a.querySelector("[data-slot=avatar]"),
        )
        .map((a) => ({ a, box: a.getBoundingClientRect() }))
        .filter(({ box }) => box.height < 44 || box.width < 44)
        .map(
          ({ a, box }) => `${a.textContent?.trim()} ${box.width}x${box.height}`,
        ),
    );
    expect(small).toEqual([]);

    await p.getByRole("button", { name: "Rechercher", exact: true }).click();
    const field = p.getByPlaceholder("Rechercher dans Cosmo");
    await expect(field).toBeVisible();
    expect((await field.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await field.fill("Cont");
    await expect(
      p.getByRole("option", { name: "Contacts", exact: true }),
    ).toBeVisible();
    await p.getByRole("button", { name: "Fermer la recherche" }).click();
    await expect(field).toBeHidden();
    expect(problems).toEqual([]);
    await phone.close();
  });
}
