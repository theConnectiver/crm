import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import {
  account,
  actors,
  baseUrl,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";
import {
  MIN_TARGET_PX,
  PHONE_MAX_WIDTH,
  UI_WIDTHS,
} from "../support/uiProbe.ts";

// UI-12: the Administration create forms are sheets opened from a "+" in the
// panel header (side sheet on desktop, bottom sheet on a phone). No form is
// permanently open, no native select and no greyed-out "+" remain, an empty
// submit says so in French and sends nothing, account rows are 56 px, and a
// load failure shows the error state with a retry. Measured at 360, 390, 430
// and 1440 px.

test.use({ actionTimeout: 10_000 });

const root = actors().root;
const PASSWORD = "A-long-throwaway-password-1";
const ROW_HEIGHT = 56;
const MIN_GAP_PX = 12;

async function openApp(
  browser: Browser,
  size: { width: number; height: number },
): Promise<{ context: BrowserContext; page: Page }> {
  const [name, ...value] = sessionCookies().root.split("=");
  const context = await browser.newContext({
    viewport: size,
    isMobile: size.width <= PHONE_MAX_WIDTH,
    hasTouch: size.width <= PHONE_MAX_WIDTH,
    locale: "fr-FR",
    extraHTTPHeaders: { "x-forwarded-for": freshAddress() },
  });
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

const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

/** Buttons, list boxes and field frames inside `scope` smaller than `min` px. */
const smallTargetsIn = (page: Page, scope: string): Promise<string[]> =>
  page.evaluate(
    ({ scope, min }) => {
      const area = document.querySelector(scope);
      if (!area) return ["scope not found"];
      return Array.from(
        area.querySelectorAll(
          'button, [role="combobox"], [data-slot="input-group"]',
        ),
      ).flatMap((el) => {
        const box = el.getBoundingClientRect();
        if (box.width === 0 || box.height === 0) return [];
        if (box.width >= min && box.height >= min) return [];
        return [
          `${el.getAttribute("aria-label") ?? el.tagName} ${Math.round(box.width)}x${Math.round(box.height)}`,
        ];
      });
    },
    { scope, min: MIN_TARGET_PX },
  );

for (const size of UI_WIDTHS) {
  const phone = size.width <= PHONE_MAX_WIDTH;

  test.describe(`at ${size.width} px`, () => {
    test("accounts: no open form, the plus opens a bounded sheet, an empty submit sends nothing, a filled one creates the account in a 56 px row", async ({
      browser,
    }) => {
      const { context, page } = await openApp(browser, size);
      const posts: string[] = [];
      page.on("request", (request) => {
        if (
          request.method() === "POST" &&
          new URL(request.url()).pathname === "/api/admin/accounts"
        ) {
          posts.push(request.url());
        }
      });
      const name = unique("ui12")
        .replace(/[^a-z0-9]/gi, "")
        .toLowerCase();
      const email = `${name}@cosmohpi.com`;

      await page.goto("/#/administration?tab=accounts");
      const plus = page.getByRole("button", {
        name: "Créer le compte",
        exact: true,
      });
      await expect(plus).toBeVisible();
      await expect(plus).toBeEnabled();

      // 1. No create form is open and no native select is drawn.
      await expect(page.locator("form")).toHaveCount(0);
      await expect(page.locator("select")).toHaveCount(0);
      if (phone) {
        const box = (await plus.boundingBox())!;
        expect(box.width).toBeGreaterThanOrEqual(MIN_TARGET_PX);
        expect(box.height).toBeGreaterThanOrEqual(MIN_TARGET_PX);
      }
      expect(await sideways(page)).toBeLessThanOrEqual(0);

      // 2. The plus opens a bounded sheet: side sheet on desktop, bottom sheet on a phone.
      await plus.click();
      const sheet = page.locator("[data-slot=drawer-popup]");
      await expect(sheet).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Créer un compte", level: 2 }),
      ).toBeVisible();
      await expect
        .poll(async () => {
          const b = await sheet.boundingBox();
          return b && Math.round(phone ? b.y + b.height : b.x + b.width);
        })
        .toBe(phone ? size.height : size.width);
      const box = (await sheet.boundingBox())!;
      if (phone) {
        expect(Math.round(box.width)).toBe(size.width);
      } else {
        expect(Math.round(box.width)).toBeLessThanOrEqual(560);
      }
      if (phone) {
        expect(await smallTargetsIn(page, "[data-slot=drawer-popup]")).toEqual(
          [],
        );
      }
      expect(await sideways(page)).toBeLessThanOrEqual(0);

      // 3. An empty submit says so in French (name and password) and sends nothing.
      await page
        .getByRole("button", { name: "Enregistrer", exact: true })
        .click();
      await expect(page.getByText("Renseignez ce champ.")).toHaveCount(2);
      expect(posts).toEqual([]);
      await expect(sheet).toBeVisible();

      // 4. A filled submit creates the account and closes the sheet.
      await page.getByLabel("Identifiant (avant le @)").fill(name);
      await page.getByRole("combobox", { name: "Domaine" }).click();
      await page
        .getByRole("option", { name: "cosmohpi.com", exact: true })
        .click();
      await page.getByLabel("Mot de passe initial").fill(PASSWORD);
      await page
        .getByRole("button", { name: "Enregistrer", exact: true })
        .click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(page.getByText(email, { exact: true })).toBeVisible();
      expect(posts).toHaveLength(1);

      // 5. The new row is 56 px high (at least 56 px once the icons wrap on a
      // phone), its delete icon is set apart, and nothing scrolls sideways.
      const row = page
        .locator('[data-slot="account-row"]')
        .filter({ hasText: email });
      const rowBox = (await row.boundingBox())!;
      if (phone) {
        expect(Math.round(rowBox.height)).toBeGreaterThanOrEqual(ROW_HEIGHT);
      } else {
        expect(Math.round(rowBox.height)).toBe(ROW_HEIGHT);
      }
      const trash = page.getByRole("button", {
        name: `Supprimer ${email}`,
        exact: true,
      });
      const gap = await trash.evaluate(
        (el) =>
          el.getBoundingClientRect().left -
          (el.previousElementSibling as HTMLElement).getBoundingClientRect()
            .right,
      );
      expect(gap).toBeGreaterThanOrEqual(MIN_GAP_PX);
      expect(await sideways(page)).toBeLessThanOrEqual(0);
      await expect(row.locator('[data-slot="avatar-fallback"]')).toHaveText(
        name.charAt(0).toUpperCase(),
      );

      // Clean up what the run created.
      const created = (await root.get("/api/admin/accounts"))
        .json<{ id: string; email: string }[]>()
        .find((entry) => entry.email === email);
      if (created) await root.delete(`/api/admin/accounts/${created.id}`);
      await context.close();
    });

    test("domains: the plus opens the sheet, an empty submit sends nothing", async ({
      browser,
    }) => {
      const { context, page } = await openApp(browser, size);
      const posts: string[] = [];
      page.on("request", (request) => {
        if (
          request.method() === "POST" &&
          new URL(request.url()).pathname === "/api/admin/domains"
        ) {
          posts.push(request.url());
        }
      });

      await page.goto("/#/administration?tab=domains");
      const plus = page.getByRole("button", {
        name: "Ajouter le domaine",
        exact: true,
      });
      await expect(plus).toBeVisible();
      await expect(plus).toBeEnabled();
      await expect(page.locator("form")).toHaveCount(0);
      await expect(page.locator("select")).toHaveCount(0);

      await plus.click();
      await expect(page.locator("[data-slot=drawer-popup]")).toBeVisible();
      if (phone) {
        expect(await smallTargetsIn(page, "[data-slot=drawer-popup]")).toEqual(
          [],
        );
      }
      await page
        .getByRole("button", { name: "Enregistrer", exact: true })
        .click();
      await expect(page.getByText("Renseignez ce champ.")).toHaveCount(1);
      expect(posts).toEqual([]);
      expect(await sideways(page)).toBeLessThanOrEqual(0);
      await context.close();
    });

    test("aliases, groups and lists: three plus icons, no select, no greyed-out button, each sheet refuses an empty submit", async ({
      browser,
    }) => {
      const { context, page } = await openApp(browser, size);
      const posts: string[] = [];
      page.on("request", (request) => {
        if (request.method() === "POST") {
          const path = new URL(request.url()).pathname;
          if (
            /^\/api\/admin\/(groups|lists)$/.test(path) ||
            /^\/api\/admin\/accounts\/[^/]+\/aliases$/.test(path)
          ) {
            posts.push(path);
          }
        }
      });

      await page.goto("/#/administration?tab=aliases");
      const panel = page.getByRole("tabpanel");
      const sheets = [
        { plus: "Ajouter l'alias", title: "Ajouter un alias" },
        { plus: "Créer le groupe", title: "Créer un groupe" },
        { plus: "Créer la liste", title: "Créer une liste de diffusion" },
      ];
      for (const { plus } of sheets) {
        const button = page.getByRole("button", { name: plus, exact: true });
        await expect(button).toBeVisible();
        await expect(button).toBeEnabled();
        if (phone) {
          const box = (await button.boundingBox())!;
          expect(box.width).toBeGreaterThanOrEqual(MIN_TARGET_PX);
          expect(box.height).toBeGreaterThanOrEqual(MIN_TARGET_PX);
        }
      }
      await expect(page.locator("select")).toHaveCount(0);
      await expect(panel.locator("button:disabled")).toHaveCount(0);
      await expect(
        page.locator("form").filter({ has: page.locator("textarea") }),
      ).toHaveCount(0);
      expect(await sideways(page)).toBeLessThanOrEqual(0);

      for (const { plus, title } of sheets) {
        await page.getByRole("button", { name: plus, exact: true }).click();
        await expect(
          page.getByRole("heading", { name: title, level: 2 }),
        ).toBeVisible();
        await page
          .getByRole("button", { name: "Enregistrer", exact: true })
          .click();
        await expect(page.getByText("Renseignez ce champ.")).toHaveCount(1);
        await page.getByRole("button", { name: "Fermer", exact: true }).click();
        await expect(page.getByRole("dialog")).toHaveCount(0);
      }
      expect(posts).toEqual([]);
      await context.close();
    });
  });
}

test("accounts: a failed load shows the error state with a retry, then the list", async ({
  browser,
}) => {
  const { context, page } = await openApp(browser, { width: 390, height: 844 });
  let failing = true;
  await page.route(/\/api\/admin\/accounts$/, (route) =>
    failing && route.request().method() === "GET"
      ? route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({
            statusCode: 500,
            error: "Internal Server Error",
            message: "Internal Server Error",
          }),
        })
      : route.fallback(),
  );
  await page.goto("/#/administration?tab=accounts");

  // The query client retries a failed read before it reports it.
  await expect(
    page.getByRole("heading", { name: "Impossible de charger les données" }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Aucun compte.")).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText("Internal Server Error");

  failing = false;
  await page.getByRole("button", { name: "Réessayer", exact: true }).click();
  await expect(
    page
      .getByRole("tabpanel", { name: "Comptes" })
      .getByText(account("root").email, { exact: true }),
  ).toBeVisible();
  await context.close();
});
