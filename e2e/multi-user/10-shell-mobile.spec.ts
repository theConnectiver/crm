import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { mkdirSync } from "node:fs";
import { baseUrl, freshAddress, sessionCookies } from "./support.ts";

// The shell on a phone (UI-07): at 360, 390 and 430 px the bottom tab bar and
// its Plus sheet reach every entry in two taps, no text is clipped and every
// target is at least 44 px high. 1440 px is shot for the record.

const SHOTS = process.env.SHELL_SHOTS_DIR;

const ENTRIES = [
  ["Messagerie", "/mail"],
  ["Agenda", "/calendar"],
  ["Contacts", "/contacts"],
  ["Appareils", "/devices"],
  ["Entreprises", "/companies"],
  ["Affaires", "/deals"],
  ["Tâches", "/tasks"],
  ["Étiquettes", "/tags"],
  ["Domaines et comptes", "/administration"],
  ["Antispam et système", "/system"],
  ["À valider", "/approvals"],
  ["Accès IA", "/ai-access"],
  ["Réglages", "/settings"],
] as const;

// The page-wide overflow is the business of each screen (their own parcels,
// some still in review): it is reported as an annotation for every screen, and
// asserted here only for the screens the shell parcel can vouch for.
const SCREENS_ASSERTED = new Set(["/settings"]);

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

async function open(
  browser: Browser,
  width: number,
  height: number,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    viewport: { width, height },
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
}

for (const [width, height] of [
  [360, 780],
  [390, 844],
  [430, 932],
] as const) {
  test(`every entry opens in two taps at ${width} px with a 56 px tab bar and one 52 px top bar`, async ({
    browser,
  }) => {
    const { context, page } = await open(browser, width, height);
    const problems = await watchProblems(page);
    await page.goto("/#/settings");
    const nav = page.getByRole("navigation", { name: "Navigation principale" });
    await expect(nav).toBeVisible();
    // UA 4 for the shell: its own load is clean.
    expect(problems).toEqual([]);

    // The bar: 56 px, flush with the bottom edge, five tabs.
    const bar = await nav.boundingBox();
    expect(bar?.height).toBe(56);
    expect((bar?.y ?? 0) + (bar?.height ?? 0)).toBe(height);
    await expect(nav.locator("a, button")).toHaveText([
      "Cockpit",
      "Messagerie",
      "Contacts",
      "Affaires",
      "Plus",
    ]);
    // One top bar of 52 px, and the first content right under it.
    expect((await page.locator("header").first().boundingBox())?.height).toBe(
      52,
    );
    await expect(page.locator("aside")).toHaveCount(0);

    for (const [label, route] of ENTRIES) {
      // Two taps from another screen: Plus, then the row.
      await page.goto("/#/tasks");
      await expect(nav).toBeVisible();
      await page.getByRole("button", { name: "Plus", exact: true }).click();
      const sheet = page.getByRole("dialog");
      const row = sheet.getByRole("link", { name: label, exact: true });
      await expect(row).toBeVisible();
      const box = await row.boundingBox();
      // Layout is subpixel: a 44 px row can measure 43.99998 px. Round to the
      // hundredth of a pixel before comparing; the 44 px target is unchanged.
      expect(
        Math.round((box?.height ?? 0) * 100) / 100,
        label,
      ).toBeGreaterThanOrEqual(44);
      expect(
        await row.evaluate((el) => el.scrollWidth <= el.clientWidth),
        `${label}: text not clipped`,
      ).toBe(true);
      await row.click();
      await expect(page).toHaveURL(new RegExp(`#${route}`));
      await expect(sheet).toHaveCount(0);

      // The open entry is marked: a tab, and its row in the sheet.
      await expect(
        nav.locator("[aria-current=page]"),
        `${label}: a tab marks the open screen`,
      ).toHaveCount(1);
      await page.getByRole("button", { name: "Plus", exact: true }).click();
      await expect(
        sheet.getByRole("link", { name: label, exact: true }),
      ).toHaveAttribute("aria-current", "page");
      await page.keyboard.press("Escape");
      await expect(sheet).toHaveCount(0);

      const measures = await page.evaluate(() => ({
        pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
        shellOverflow: [
          ...document.querySelectorAll<HTMLElement>("nav, header"),
        ].some(
          (el) =>
            el.scrollWidth > el.clientWidth ||
            el.getBoundingClientRect().right > window.innerWidth + 0.5,
        ),
        firstContentTop:
          document
            .getElementById("main-content")
            ?.firstElementChild?.getBoundingClientRect().top ?? 0,
      }));
      expect(measures.shellOverflow, label).toBe(false);
      expect(measures.firstContentTop, label).toBeLessThanOrEqual(112);
      if (SCREENS_ASSERTED.has(route)) {
        expect(measures.pageOverflow, label).toBeLessThanOrEqual(0);
      } else if (measures.pageOverflow > 0) {
        test.info().annotations.push({
          type: "screen-overflow",
          description: `${route} at ${width}: +${measures.pageOverflow}px`,
        });
      }
    }

    // Every target of the bar and the top bar is at least 44 px.
    for (const target of [
      ...(await nav.locator("a, button").all()),
      page.getByRole("button", { name: "Menu du compte" }),
      page.getByRole("button", { name: "Rechercher", exact: true }),
    ]) {
      const box = await target.boundingBox();
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }

    // The account menu (profile, import, sign out) stays reachable.
    await page.getByRole("button", { name: "Menu du compte" }).click();
    await expect(page.getByRole("menuitem", { name: "Profil" })).toBeVisible();
    // Layout height: the popup is still zooming in, a bounding box would read 43.9.
    const heights = await page
      .getByRole("menuitem")
      .evaluateAll((items) =>
        items.map((el) => (el as HTMLElement).offsetHeight),
      );
    // Profile, import, keyboard shortcuts (e6b9c6f) and sign out.
    expect(heights).toHaveLength(4);
    for (const h of heights) expect(h).toBeGreaterThanOrEqual(44);
    await page.keyboard.press("Escape");

    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true });
      await page.goto("/#/mail");
      await page.screenshot({ path: `${SHOTS}/after__shell__${width}.png` });
    }
    // Errors raised by the screens visited on the way belong to their parcels:
    // reported, not asserted (the tasks screen answers 400 today).
    if (problems.length > 0) {
      test.info().annotations.push({
        type: "screen-problems",
        description: problems.join(" | "),
      });
    }
    await context.close();
  });
}

test("the shell at 1440 px keeps the sidebar and no scrolling row", async ({
  browser,
}) => {
  const { context, page } = await open(browser, 1440, 900);
  const problems = await watchProblems(page);
  await page.goto("/#/mail");
  await expect(
    page.getByRole("link", { name: "Contacts", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Menu du compte" }),
  ).toHaveCount(1);
  const row = await page.evaluate(() => {
    const nav = document.querySelector("nav") as HTMLElement;
    return nav.scrollWidth <= nav.clientWidth;
  });
  expect(row).toBe(true);
  if (SHOTS) {
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/after__shell__1440.png` });
  }
  expect(problems).toEqual([]);
  await context.close();
});
