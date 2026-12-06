import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { baseUrl, freshAddress, sessionCookies } from "./support.ts";

// Error texts of the Domaines et comptes screen: a refused name and a server
// failure both show a French sentence, never the server's English text, at
// 1440 and 390 px, and the page never scrolls sideways.

const open = async (
  browser: Browser,
  size: { width: number; height: number },
): Promise<{ context: BrowserContext; page: Page }> => {
  const context = await browser.newContext({
    viewport: size,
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
  return { context, page: await context.newPage() };
};

for (const size of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`a refused domain name reads in French at ${size.width} px`, async ({
    browser,
  }) => {
    const { context, page } = await open(browser, size);
    await page.goto("/#/administration?tab=domains");
    await page.getByRole("button", { name: "Ajouter le domaine" }).click();
    await page.getByLabel("Nom du domaine").fill("pas un domaine");
    await page.getByRole("button", { name: "Enregistrer" }).click();

    const alert = page.getByRole("alert");
    await expect(alert).toHaveText(
      "Saisissez un nom de domaine valide, par exemple exemple.fr.",
    );
    await expect(page.locator("body")).not.toContainText("must be");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await context.close();
  });
}

test("a server failure on the domain list reads in French, not 'Internal Server Error'", async ({
  browser,
}) => {
  const { context, page } = await open(browser, { width: 390, height: 844 });
  await page.route("**/api/admin/domains", (route) =>
    route.fulfill({
      status: 500,
      contentType: "application/json",
      body: JSON.stringify({
        statusCode: 500,
        error: "Internal Server Error",
        message: "Internal Server Error",
      }),
    }),
  );
  await page.goto("/#/administration?tab=domains");

  // The query client retries a failed read before it reports it.
  await expect(page.getByRole("alert")).toContainText(
    "Le serveur a rencontré un problème. Réessayez dans un instant.",
    { timeout: 20_000 },
  );
  await expect(page.locator("body")).not.toContainText("Internal Server Error");
  await context.close();
});
