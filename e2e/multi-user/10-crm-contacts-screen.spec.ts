import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
  type Response,
} from "@playwright/test";
import { account, baseUrl, freshAddress, sessionCookies } from "./support.ts";

// The CRM contact records (UX-CRMContacts), through the page: a clean load of
// the list and of the create form at 1440 and 390 px, and the "Responsable de
// compte" picker listing the users. The Stalwart fixture of this stack has no
// shared address book, so a contact cannot be written here: create, edit and
// the owner filter are proven in the component tests of contacts/ against the
// real HTTP data provider. The page reuses the session the global setup stored
// for A (the image limits logins per account).

test.describe.configure({ mode: "serial" });

let context: BrowserContext;
let page: Page;

async function sessionContext(
  browser: Browser,
  viewport: { width: number; height: number },
) {
  const [name, ...value] = sessionCookies().a.split("=");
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

test.beforeAll(async ({ browser }) => {
  context = await sessionContext(browser, { width: 1440, height: 900 });
  page = await context.newPage();
});

test.afterAll(async () => {
  await context.close();
});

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
]) {
  test(`the contact list and the create form load cleanly at ${viewport.width} px`, async ({
    browser,
  }) => {
    const ctx = await sessionContext(browser, viewport);
    const view = await ctx.newPage();
    const problems = watchLoad(view);

    await view.goto("/#/contacts");
    await expect(
      view.getByRole("heading", { name: "Contacts", level: 1 }),
    ).toBeVisible();
    await view.waitForLoadState("networkidle");

    await view.goto("/#/contacts/create");
    await expect(
      view.getByRole("combobox", { name: "Responsable" }),
    ).toBeVisible();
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

test("the Responsable picker lists the users by name, never by e-mail", async () => {
  await page.goto("/#/contacts/create");
  await expect(
    page.getByRole("combobox", { name: "Entreprise" }),
  ).toBeVisible();
  await expect(
    page.getByRole("combobox", { name: "Organisation" }),
  ).toHaveCount(0);
  await page.getByRole("combobox", { name: "Responsable" }).click();
  for (const [key, name] of [
    ["root", "Root"],
    ["a", "A"],
    ["b", "B"],
  ] as const) {
    await expect(page.getByRole("option", { name, exact: true })).toBeVisible();
    await expect(
      page.getByRole("option", { name: account(key).email }),
    ).toHaveCount(0);
  }
  await page.keyboard.press("Escape");
});
