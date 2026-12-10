import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
  type Response,
} from "@playwright/test";
import {
  baseUrl,
  fixtureUrl,
  freshAddress,
  sessionCookies,
} from "./support.ts";

// The Messagerie screen (L22 mail), signed in as the super-admin: the mailbox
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

/**
 * The fixture breaks one mailbox on purpose (alice@cosmohpi.com, account "d"):
 * the app shows it as unavailable, so its one failing folder request is
 * expected and is not a load problem. Every other failure still counts.
 */
const BROKEN_FOLDERS = /\/api\/mail\/accounts\/d\/mailboxes$/;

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
    if (BROKEN_FOLDERS.test(message.location().url)) return;
    if (message.type() === "error") problems.consoleErrors.push(message.text());
  });
  target.on("pageerror", (error) => problems.pageErrors.push(error.message));
  target.on("response", (response: Response) => {
    if (response.status() >= 400 && !BROKEN_FOLDERS.test(response.url()))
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

/** The sidebar section of one mailbox (the account tree replaced the mailbox picker). */
function boxSection(page: Page, email: string) {
  return page
    .getByRole("navigation", { name: "Boîtes et dossiers" })
    .locator("section")
    .filter({
      has: page.getByRole("button", {
        name: new RegExp(`^(Replier|Déplier) la boîte ${email}$`),
      }),
    });
}

const viewports = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
  { width: 360, height: 780 },
];

// On a phone the mailbox picker lives in the folders drawer (UI-38): open it
// to reach the picker, close it to reach the list. On a computer both are
// always in view, so these two do nothing.
const isPhone = (viewport: { width: number }) => viewport.width < 760;
async function openFolders(page: Page, viewport: { width: number }) {
  if (isPhone(viewport))
    await page.getByRole("button", { name: /^Boîtes et dossiers/ }).click();
}
async function closeFolders(page: Page, viewport: { width: number }) {
  if (!isPhone(viewport)) return;
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("dialog", { name: "Boîtes et dossiers" }),
  ).toHaveCount(0);
}

for (const viewport of viewports) {
  test(`the super-admin lands on their own mailbox, cleanly, at ${viewport.width} px`, async ({
    browser,
  }) => {
    const ctx = await sessionContext(browser, viewport);
    const page = await ctx.newPage();
    const problems = watchLoad(page);

    await page.goto("/#/mail");

    await expect(
      page.getByRole("heading", { name: "Messagerie", level: 1 }),
    ).toBeVisible();
    await openFolders(page, viewport);
    // The own mailbox is the one open: its Réception is the current folder.
    await expect(
      boxSection(page, "root@example.test").locator(
        'button[aria-current="true"]',
      ),
    ).toContainText("Réception");
    await closeFolders(page, viewport);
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

// UA 3 (amendment 2026-12-02): a mouse click inside the list frames no column,
// pane or window; the keyboard (Tab) shows its place on the control itself.
const FRAMEABLE =
  'main, nav, aside, section, ul, ol, table, [role="region"], [role="dialog"], [role="toolbar"], [role="list"]';

for (const width of [1440, 390]) {
  test(`a click in the mail list frames no column, and Tab marks the control at ${width} px`, async ({
    browser,
  }) => {
    const ctx = await sessionContext(browser, {
      width,
      height: width > 760 ? 900 : 844,
    });
    const page = await ctx.newPage();
    await page.route("**/messages/*/render*", (route) =>
      route.fulfill({
        contentType: "text/html; charset=utf-8",
        headers: { "content-security-policy": "default-src 'none'" },
        body: "<!doctype html><body><p>Hello</p></body>",
      }),
    );
    await page.goto("/#/mail");
    // A click that keeps focus inside the list column (the complaint): the
    // row checkbox, not the subject, which would open the reader.
    await page.getByRole("checkbox").nth(1).click();
    await expect(page.getByText("1 sélectionné")).toBeVisible();

    const framed = await page.evaluate((selector) => {
      const found: string[] = [];
      for (const el of document.querySelectorAll<HTMLElement>(selector)) {
        const box = el.getBoundingClientRect();
        if (box.width === 0 || box.height === 0) continue;
        const style = getComputedStyle(el);
        const hasOutline =
          style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0;
        const hasRing =
          style.boxShadow !== "none" && /rgb/.test(style.boxShadow);
        if (hasOutline || hasRing)
          found.push(
            `${el.tagName.toLowerCase()}[${el.getAttribute("aria-label") ?? ""}]`,
          );
      }
      return found;
    }, FRAMEABLE);
    expect(framed).toEqual([]);

    await page.keyboard.press("Tab");
    const marker = await page.evaluate((selector) => {
      const el = document.activeElement as HTMLElement;
      const style = getComputedStyle(el);
      const outlined =
        style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0;
      const underlined = style.textDecorationLine.includes("underline");
      const framedAncestor = el.parentElement?.closest<HTMLElement>(selector);
      return {
        focusVisible: el.matches(":focus-visible"),
        marked: outlined || underlined || /rgb/.test(style.boxShadow),
        tag: el.tagName.toLowerCase(),
        ancestorOutline: framedAncestor
          ? getComputedStyle(framedAncestor).outlineStyle
          : "none",
      };
    }, FRAMEABLE);
    expect(marker.tag).not.toBe("body");
    expect(marker.focusVisible).toBe(true);
    expect(marker.marked).toBe(true);
    expect(marker.ancestorOutline).toBe("none");
    await ctx.close();
  });
}

// MAIL-AllBoxes: the super-admin sees every Stalwart mailbox, including one the
// CRM has no user for (contact@), and works in the one picked.
for (const viewport of viewports) {
  test(`the super-admin picks a Stalwart-only mailbox, reads it and sends from its address at ${viewport.width} px`, async ({
    browser,
  }) => {
    const ctx = await sessionContext(browser, viewport);
    const page = await ctx.newPage();
    const problems = watchLoad(page);
    await page.goto("/#/mail");
    await openFolders(page, viewport);
    const rootBox = boxSection(page, "root@example.test");
    await expect(rootBox.locator('button[aria-current="true"]')).toContainText(
      "Réception",
    );
    await page.waitForLoadState("networkidle");
    // UA 4 on load: nothing is reported before another mailbox is picked.
    expect(problems).toEqual(clean);

    const addresses = await page
      .getByRole("navigation", { name: "Boîtes et dossiers" })
      .getByRole("button", {
        name: /^(Replier|Déplier) la boîte .+@(example\.test|cosmohpi\.com)$/,
      })
      .evaluateAll((els) =>
        els.map((el) => (el.getAttribute("aria-label") ?? "").split(" ").pop()),
      );
    await boxSection(page, "contact@example.test")
      .getByRole("button", { name: /^Réception/ })
      .click();

    expect(addresses).toEqual([
      "a@example.test",
      "alice@cosmohpi.com",
      "b@example.test",
      "c@example.test",
      "contact@example.test",
      "root@example.test",
      "vide@example.test",
    ]);
    await expect(
      page.getByRole("button", { name: /Quote request from a prospect/ }),
    ).toBeVisible();
    await expect(page.getByText("Private to root")).toHaveCount(0);
    // A pick closes the drawer on a phone; reopened, the tree marks the new box.
    await openFolders(page, viewport);
    await expect(
      boxSection(page, "contact@example.test").locator(
        'button[aria-current="true"]',
      ),
    ).toContainText("Réception");
    await closeFolders(page, viewport);

    await page.getByRole("button", { name: "Nouveau message" }).click();
    // One identity: the sender shows as text, and it is the box's own address.
    await expect(
      page.getByText("Contact <contact@example.test>"),
    ).toBeVisible();
    await page.getByRole("combobox", { name: "À" }).fill("bob@example.org");
    await page.keyboard.press("Enter");
    await page.getByRole("textbox", { name: "Objet" }).fill("From the box");
    await page.getByRole("textbox", { name: "Message" }).click();
    await page.keyboard.type("Hello");
    await page.getByRole("button", { name: "Envoyer", exact: true }).click();
    await expect(page.getByText("Message envoyé.")).toBeVisible();
    await page.waitForLoadState("networkidle");

    const state = await (await fetch(`${fixtureUrl}/__fixture/state`)).json();
    expect(state.lastSubmission).toContain("contact@example.test");
    // Opening the picker makes the select library add a <style> element that
    // the CSP refuses (blocked, no visible effect; reported in the PR). That
    // one violation is the only one tolerated here; nothing else may appear.
    expect({
      ...problems,
      consoleErrors: problems.consoleErrors.filter(
        (m) => !/Applying inline style violates/.test(m),
      ),
      cspViolations: problems.cspViolations.filter((b) => b !== "inline"),
    }).toEqual(clean);
    expect(problems.consoleErrors.length).toBeLessThanOrEqual(1);
    expect(problems.cspViolations.length).toBeLessThanOrEqual(1);
    const layout = await layoutProblems(page);
    expect(layout.overflow).toBeLessThanOrEqual(0);
    if (viewport.width < 760) expect(layout.small).toEqual([]);
    await ctx.close();
  });
}

// The real shell keeps its 232 px sidebar at 768 px, so the screen has about
// 536 px: it follows the width of its own container, never the window's.
test("fits the width left by the sidebar at 768 px, in the list and with a message open", async ({
  browser,
}) => {
  const ctx = await sessionContext(browser, { width: 768, height: 1024 });
  const page = await ctx.newPage();
  await page.route("**/messages/*/render*", (route) =>
    route.fulfill({
      contentType: "text/html; charset=utf-8",
      headers: { "content-security-policy": "default-src 'none'" },
      body: "<!doctype html><body><p>Hello</p></body>",
    }),
  );
  await page.goto("/#/mail");
  await expect(
    page.getByRole("button", { name: "Private to root" }),
  ).toBeVisible();
  await page.waitForLoadState("networkidle");

  // The sidebar is really there: this is the shell, not the screen alone.
  await expect(page.getByRole("link", { name: "Messagerie" })).toBeVisible();
  const sideways = () =>
    page.evaluate(() => ({
      page: document.documentElement.scrollWidth - window.innerWidth,
      screen: Math.max(
        0,
        ...[...document.querySelectorAll<HTMLElement>("main *")].map(
          (el) => el.getBoundingClientRect().right - window.innerWidth,
        ),
      ),
    }));
  expect((await sideways()).page).toBeLessThanOrEqual(0);
  expect((await sideways()).screen).toBeLessThanOrEqual(0);
  await expect(
    page.getByRole("combobox", { name: "Trier les messages" }),
  ).toBeInViewport({ ratio: 1 });

  await page.getByRole("button", { name: "Private to root" }).click();
  await expect(
    page.getByRole("region", { name: "Détail du message" }),
  ).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect((await sideways()).page).toBeLessThanOrEqual(0);
  expect((await sideways()).screen).toBeLessThanOrEqual(0);
  await expect(
    page.getByRole("button", { name: "Répondre", exact: true }),
  ).toBeInViewport();
  await ctx.close();
});
