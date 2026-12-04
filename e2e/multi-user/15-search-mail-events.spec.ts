import { expect, test, type Browser } from "@playwright/test";
import {
  account,
  baseUrl,
  fixtureUrl,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";

// INT-14: the global search also finds the signed-in user's own mails (and
// events). Searching a known subject lists it under "Messages", choosing it
// opens that message in Messagerie, another mailbox's mail never shows, the
// targets are 44 px on a phone and the text is French.

async function signedIn(
  browser: Browser,
  viewport: { width: number; height: number },
  who: "root" | "a" = "root",
) {
  const [name, ...value] = sessionCookies()[who].split("=");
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

for (const width of [360, 390, 430, 1440]) {
  test(`finds a mail by subject and opens it at ${width} px`, async ({
    browser,
  }) => {
    const ctx = await signedIn(browser, { width, height: 900 });
    const page = await ctx.newPage();
    await page.goto("/#/");

    await page.getByRole("button", { name: "Rechercher", exact: true }).click();
    const field = page.getByRole("combobox", { name: "Rechercher" });
    await field.fill("Private to root");

    const mail = page.getByRole("option", { name: /Private to root/ });
    await expect(mail).toBeVisible();
    // French group heading, and nothing of another mailbox
    await expect(page.getByText("Messages", { exact: true })).toBeVisible();
    await expect(page.getByText("Quote request from a prospect")).toHaveCount(
      0,
    );

    if (width < 768) {
      const small = await page.evaluate(() =>
        [
          ...document.querySelectorAll<HTMLElement>(
            "[role=dialog] input, [role=dialog] button, [role=option]",
          ),
        ]
          .filter((el) => el.getClientRects().length > 0)
          .map((el) => ({ el, box: el.getBoundingClientRect() }))
          .filter(({ box }) => box.height < 44 || box.width < 44)
          .map(({ el, box }) => `${el.tagName} ${box.width}x${box.height}`),
      );
      expect(small).toEqual([]);
    }

    await mail.click();
    await expect(page).toHaveURL(/#\/mail\?message=root-m1/);
    await expect(
      page.getByRole("heading", { name: "Messagerie", level: 1 }),
    ).toBeVisible();
    await ctx.close();
  });
}

test("never shows another user's mail in the search", async ({ browser }) => {
  const ctx = await signedIn(browser, { width: 390, height: 844 });
  const page = await ctx.newPage();
  await page.goto("/#/");

  await page.getByRole("button", { name: "Rechercher", exact: true }).click();
  await page.getByRole("combobox", { name: "Rechercher" }).fill("Quote");

  await expect(page.getByText("Aucun résultat")).toBeVisible();
  await expect(page.getByText("Quote request from a prospect")).toHaveCount(0);
  await ctx.close();
});

for (const width of [390, 1440]) {
  test(`finds an event by title and opens it, focused in the Agenda, at ${width} px`, async ({
    browser,
  }) => {
    const root = account("root");
    const title = unique("Revue trimestrielle");
    const seeded = await fetch(`${fixtureUrl}/__fixture/seed-event`, {
      method: "POST",
      body: JSON.stringify({
        account: root.id,
        event: {
          title,
          start: "2026-12-03T09:00:00",
          duration: "PT1H",
          timeZone: "Europe/Paris",
          calendarIds: { [`${root.id}-cal`]: true },
        },
      }),
    });
    expect(seeded.ok).toBe(true);

    const ctx = await signedIn(browser, { width, height: 900 });
    const page = await ctx.newPage();
    await page.goto("/#/");
    await page.getByRole("button", { name: "Rechercher", exact: true }).click();
    await page.getByRole("combobox", { name: "Rechercher" }).fill(title);
    await page.getByRole("option", { name: new RegExp(title) }).click();

    await expect(page).toHaveURL(/#\/calendar\?date=2026-12-03&event=/);
    await expect(
      page.getByRole("heading", { name: "Agenda", level: 1 }),
    ).toBeAttached();
    const found = page.locator("[data-found-event]");
    await expect(found).toBeVisible();
    await expect(found).toContainText(title);
    await expect(found).toBeFocused();
    await ctx.close();
  });
}
