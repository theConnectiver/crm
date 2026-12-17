import {
  expect,
  test,
  type Browser,
  type Page,
  type Response,
} from "@playwright/test";
import { baseUrl, freshAddress, sessionCookies } from "./support.ts";

// The contact list, through the page signed in as the super-admin: it loads
// clean with one level-one heading and no sideways scroll at 1440, 390 and
// 360 px, and the former /address-book address lands on it. The senders view
// is proven in the component tests of contacts/ (this stack's Stalwart fixture
// has no address book).

async function rootContext(
  browser: Browser,
  viewport: { width: number; height: number },
) {
  const [name, ...value] = sessionCookies().root.split("=");
  const ctx = await browser.newContext({
    viewport,
    locale: "fr-FR",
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

/** Listens for the four kinds of load problem (UA 4). */
function watchLoad(target: Page) {
  const problems = {
    consoleErrors: [] as string[],
    pageErrors: [] as string[],
    cspViolations: [] as string[],
    badResponses: [] as string[],
  };
  target.on("console", (message) => {
    if (message.type() === "error") problems.consoleErrors.push(message.text());
  });
  target.on("pageerror", (error) => problems.pageErrors.push(error.message));
  target.on("response", (response: Response) => {
    if (response.status() >= 400)
      problems.badResponses.push(`${response.status()} ${response.url()}`);
  });
  void target.exposeFunction("__reportCsp", (blocked: string) =>
    problems.cspViolations.push(blocked),
  );
  void target.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      (window as unknown as Record<string, (b: string) => void>).__reportCsp(
        event.blockedURI,
      );
    });
  });
  return problems;
}

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
  { width: 360, height: 780 },
]) {
  test(`the contact list loads cleanly at ${viewport.width} px`, async ({
    browser,
  }) => {
    const ctx = await rootContext(browser, viewport);
    const view = await ctx.newPage();
    const problems = watchLoad(view);
    await view.goto("/#/contacts");
    await expect(
      view.getByRole("heading", { name: "Contacts", level: 1 }),
    ).toBeVisible();
    await expect(view.getByRole("heading", { level: 1 })).toHaveCount(1);
    await view.waitForLoadState("networkidle");

    expect(problems).toEqual({
      consoleErrors: [],
      pageErrors: [],
      cspViolations: [],
      badResponses: [],
    });
    const overflow = await view.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await ctx.close();
  });
}

test("the former address book address lands on the contact list", async ({
  browser,
}) => {
  const ctx = await rootContext(browser, { width: 1440, height: 900 });
  const view = await ctx.newPage();
  await view.goto("/#/address-book");
  await expect(view).toHaveURL(/#\/contacts/);
  await expect(
    view.getByRole("heading", { name: "Contacts", level: 1 }),
  ).toBeVisible();
  await ctx.close();
});
