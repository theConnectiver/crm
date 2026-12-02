import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
  type Response,
} from "@playwright/test";
import { baseUrl, freshAddress, sessionCookies } from "./support.ts";

// The Courrier screen (L22 mail), signed in as the super-admin: the mailbox
// opened is the one of the signed-in user, not the first account the server
// lists (a@example.test sorts before root@example.test). At 1440, 390 and
// 360 px: one h1, no sideways scroll, touch targets of 44 px on a phone, and
// the main flow (open a message, reply) works at phone width.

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

/** Listens for the four kinds of load problem (UA 4). */
function watchLoad(target: Page) {
  const problems = {
    consoleErrors: [] as string[],
    pageErrors: [] as string[],
    cspViolations: [] as string[],
    badResponses: [] as string[],
  };
  target.on("console", (message) => {
    // The reader frame is sandboxed without scripts on purpose; the browser
    // reports the init script of this watcher as blocked there. Nothing of
    // the app runs in that frame, so that one message is not a defect.
    if (
      /^Blocked script execution in '[^']*\/render\?[^']*' because the document's frame is sandboxed/.test(
        message.text(),
      )
    )
      return;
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

const clean = {
  consoleErrors: [],
  pageErrors: [],
  cspViolations: [],
  badResponses: [],
};

/** Interactive elements on screen narrower or shorter than 44 px, and sideways overflow. */
async function layoutProblems(page: Page) {
  return page.evaluate(() => {
    const small: string[] = [];
    const selector =
      "button, a[href], input:not([type=hidden]), select, textarea, [role=tab], [role=menuitem], [role=checkbox], [role=combobox], [role=option]";
    for (const el of document.querySelectorAll<HTMLElement>(selector)) {
      const style = getComputedStyle(el);
      if (style.visibility === "hidden" || style.display === "none") continue;
      // The screen, not the shell sidebar (another parcel); the mail folder pane is a nav too.
      // (Dialogs and sheets are portalled out of both, so they are kept too.)
      if (
        el.closest('nav:not([aria-label="Boîtes et dossiers"]), aside') ||
        el.classList.contains("sr-only")
      )
        continue;
      if (el.matches("a[href='/'], a[href='#/'], [aria-hidden=true]")) continue;
      // A checkbox is operated through its 44 px label.
      const target =
        el.getAttribute("role") === "checkbox" ||
        el.matches("input[type=checkbox]")
          ? (el.closest("label") ?? el)
          : el;
      const box = target.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      if (box.bottom < 0 || box.top > window.innerHeight * 4) continue;
      if (Math.round(box.width) < 44 || Math.round(box.height) < 44)
        small.push(
          `${el.outerHTML.slice(0, 160)} ${el.tagName.toLowerCase()} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 30)}" ${Math.round(box.width)}x${Math.round(box.height)}`,
        );
    }
    return {
      small,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
}

const viewports = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
  { width: 360, height: 780 },
];

for (const viewport of viewports) {
  test(`the super-admin lands on their own mailbox, cleanly, at ${viewport.width} px`, async ({
    browser,
  }) => {
    const ctx = await sessionContext(browser, viewport);
    const page = await ctx.newPage();
    const problems = watchLoad(page);

    await page.goto("/#/mail");

    await expect(
      page.getByRole("heading", { name: "Courrier", level: 1 }),
    ).toBeVisible();
    await expect(
      page.getByRole("combobox", { name: "Boîte aux lettres" }),
    ).toContainText("root@example.test");
    await expect(page.getByText("Private to root")).toBeVisible();
    await page.waitForLoadState("networkidle");

    expect(problems).toEqual(clean);
    const layout = await layoutProblems(page);
    expect(layout.overflow).toBeLessThanOrEqual(0);
    if (viewport.width < 760) expect(layout.small).toEqual([]);
    await ctx.close();
  });
}

for (const width of [390, 360]) {
  test(`opens a message and starts a reply at ${width} px`, async ({
    browser,
  }) => {
    const ctx = await sessionContext(browser, { width, height: 780 });
    const page = await ctx.newPage();
    const problems = watchLoad(page);
    // The default fixture message has no HTML part; the reader's frame gets a
    // plain document so the flow does not depend on that.
    await page.route("**/messages/*/render*", (route) =>
      route.fulfill({
        contentType: "text/html; charset=utf-8",
        headers: { "content-security-policy": "default-src 'none'" },
        body: "<!doctype html><body><p>Hello</p></body>",
      }),
    );
    await page.goto("/#/mail");

    await page.getByRole("button", { name: "Private to root" }).click();
    await expect(
      page.getByRole("region", { name: "Détail du message" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Répondre", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Envoyer", exact: true }),
    ).toBeVisible();
    await page.waitForLoadState("networkidle");

    expect(problems).toEqual(clean);
    const layout = await layoutProblems(page);
    expect(layout.overflow).toBeLessThanOrEqual(0);
    expect(layout.small).toEqual([]);
    await ctx.close();
  });
}
