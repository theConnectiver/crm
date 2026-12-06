import {
  expect,
  test,
  type Browser,
  type BrowserContext,
} from "@playwright/test";
import { baseUrl, freshAddress, sessionCookies } from "./support.ts";

// Mail reply at desktop width: from 768 px the reply opens under the message in
// the reading pane, with no composer window (see 12-mail-screen for phones).

async function sessionContext(
  browser: Browser,
  viewport: { width: number; height: number },
): Promise<BrowserContext> {
  const [name, ...value] = sessionCookies().root.split("=");
  const ctx = await browser.newContext({
    viewport,
    locale: "fr-FR",
    hasTouch: viewport.width < 760,
    extraHTTPHeaders: { "x-forwarded-for": freshAddress() },
  });
  await ctx.addCookies([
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
  return ctx;
}

test("a reply opens under the message inside the reading pane at 1440 px", async ({
  browser,
}) => {
  const ctx = await sessionContext(browser, { width: 1440, height: 900 });
  const page = await ctx.newPage();
  await page.route("**/messages/*/render*", (route) =>
    route.fulfill({
      contentType: "text/html; charset=utf-8",
      headers: { "content-security-policy": "default-src 'none'" },
      body: "<!doctype html><body><p>Hello</p></body>",
    }),
  );
  await page.goto("/#/mail");

  await page.getByRole("button", { name: "Private to root" }).click();
  const pane = page.getByRole("region", { name: "Détail du message" });
  await pane.getByRole("button", { name: "Répondre", exact: true }).click();

  await expect(
    pane.getByRole("button", { name: "Envoyer", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await ctx.close();
});
