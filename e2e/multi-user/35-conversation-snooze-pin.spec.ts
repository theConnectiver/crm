import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { baseUrl, freshAddress, sessionCookies } from "./support.ts";

// CAL-4: snooze and pin on the conversation list. No mail index can be seeded
// here, so the list answers are served by a small stateful stub that behaves
// like the server (snoozed rows leave the active view, pinned rows come first).
// Waits are bounded expectations on state, never fixed sleeps.

type Row = {
  key: string;
  contactId: number | null;
  address: string | null;
  displayName: string;
  lastAt: number;
  lastSubject: string;
  lastDirection: "in" | "out";
  unreadCount: number;
  ambiguous: boolean;
  pinned: boolean;
  snoozedUntil: number | null;
};

const NOW = Date.now();
const row = (n: number, name: string, ageMin: number): Row => ({
  key: `c-${n}`,
  contactId: n,
  address: null,
  displayName: name,
  lastAt: NOW - ageMin * 60_000,
  lastSubject: `Sujet ${name}`,
  lastDirection: "in",
  unreadCount: 0,
  ambiguous: false,
  pinned: false,
  snoozedUntil: null,
});

async function stubServer(page: Page, calls: string[]) {
  const rows = [row(1, "Alice", 5), row(2, "Bruno", 10), row(3, "Chloé", 15)];
  await page.route(/\/api\/mail\/conversations/, (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const m = /conversations\/([^/]+)\/(snooze|pin)$/.exec(url.pathname);
    if (m) {
      const target = rows.find((r) => r.key === decodeURIComponent(m[1]!))!;
      calls.push(`${req.method()} ${m[2]} ${req.postData() ?? ""}`);
      if (m[2] === "pin") target.pinned = req.method() === "PUT";
      else if (req.method() === "PUT") {
        const body = JSON.parse(req.postData() ?? "{}") as {
          preset?: string;
          until?: number;
        };
        target.snoozedUntil = body.until ?? NOW + 86_400_000;
      } else target.snoozedUntil = null;
      return route.fulfill({ json: { pinned: target.pinned } });
    }
    const snoozed = url.searchParams.get("snoozed") === "true";
    const items = rows
      .filter((r) => (r.snoozedUntil !== null) === snoozed)
      .sort(
        (a, b) => Number(b.pinned) - Number(a.pinned) || b.lastAt - a.lastAt,
      );
    return route.fulfill({ json: { items, nextCursor: null } });
  });
}

async function sessionContext(
  browser: Browser,
  width: number,
): Promise<BrowserContext> {
  const phone = width < 768;
  const [name, ...value] = sessionCookies().root.split("=");
  const ctx = await browser.newContext({
    viewport: { width, height: 900 },
    locale: "fr-FR",
    isMobile: phone,
    hasTouch: phone,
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

const names = (page: Page) =>
  page.locator("section li").locator("span.font-medium");

for (const width of [390, 1440]) {
  test(`snooze hides a conversation and wakes it back; pin keeps it on top at ${width} px`, async ({
    browser,
  }) => {
    const ctx = await sessionContext(browser, width);
    const page = await ctx.newPage();
    const calls: string[] = [];
    await stubServer(page, calls);
    await page.goto("/#/conversations");
    await expect(names(page)).toHaveText(["Alice", "Bruno", "Chloé"]);

    // Pin the oldest: it moves to the top.
    await page
      .getByRole("button", { name: "Épingler la conversation avec Chloé" })
      .click();
    await expect(names(page)).toHaveText(["Chloé", "Alice", "Bruno"]);
    await expect(
      page.getByRole("button", {
        name: "Désépingler la conversation avec Chloé",
      }),
    ).toBeVisible();

    // Snooze with a preset: it leaves the active view and shows under "En attente".
    await page
      .getByRole("button", {
        name: "Mettre en attente la conversation avec Alice",
      })
      .click();
    await page.getByRole("button", { name: "Demain matin" }).click();
    await expect(names(page)).toHaveText(["Chloé", "Bruno"]);
    await page.getByRole("button", { name: "En attente", exact: true }).click();
    await expect(names(page)).toHaveText(["Alice"]);
    expect(calls).toContain('PUT snooze {"preset":"tomorrow"}');

    // Wake it: it returns to the active list.
    await page
      .getByRole("button", {
        name: "Remettre la conversation avec Alice dans la liste",
      })
      .click();
    await expect(
      page.getByText("Aucune conversation en attente."),
    ).toBeVisible();
    await page.getByRole("button", { name: "En cours" }).click();
    await expect(names(page)).toHaveText(["Chloé", "Alice", "Bruno"]);

    // Touch targets reach 44 px under 768 px.
    if (width < 768) {
      for (const button of await page.locator("section li button").all()) {
        const box = await button.boundingBox();
        expect(box!.width).toBeGreaterThanOrEqual(44);
        expect(box!.height).toBeGreaterThanOrEqual(44);
      }
    }
    await ctx.close();
  });
}
