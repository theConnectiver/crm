import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import {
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

// UI-09: every Administration delete (account, domain, alias, group, mailing
// list, queue message) hides the row at once and shows "<objet> supprimé" with
// "Annuler" for 6 s (10 s for accounts and domains). "Annuler" restores the row
// and sends no DELETE; after the delay exactly one DELETE is sent; no dialog.
// Measured at 360, 390, 430 and 1440 px. The queue message is the shared
// fixture message q1: its DELETE is answered by a stub so it is never removed.

test.use({ actionTimeout: 10_000 });

const root = actors().root;
const SHORT_MS = 6000;
const LONG_MS = 10000;
const PASSWORD = "A-long-throwaway-password-1";

/** A lowercase letters-and-digits name no earlier run can have used. */
const slug = (label: string): string =>
  unique(label)
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase();

/** Creates one object through the admin API and returns its id. */
async function create(path: string, json: unknown): Promise<string> {
  const answer = await root.call("POST", path, { json });
  expect(answer.status, path).toBeLessThan(300);
  return answer.json<{ id: string }>().id;
}

type Prepared = {
  /** Hash route that shows the row. */
  url: string;
  /** Accessible name of the trash icon of the row. */
  trash: string;
  /** Text of the undo toast. */
  toast: string;
  /** Path of the DELETE the app sends. */
  deletePath: RegExp;
  /** Answer the DELETE with a stub instead of reaching the server. */
  stub: boolean;
};

type Site = { name: string; delayMs: number; prepare: () => Promise<Prepared> };

const sites: Site[] = [
  {
    name: "account",
    delayMs: LONG_MS,
    prepare: async () => {
      const name = slug("ua");
      const email = `${name}@cosmohpi.com`;
      const id = await create("/api/admin/accounts", {
        name,
        domainId: "b",
        password: PASSWORD,
      });
      return {
        url: "/#/administration?tab=accounts",
        trash: `Supprimer ${email}`,
        toast: `Compte ${email} supprimé`,
        deletePath: new RegExp(`^/api/admin/accounts/${id}$`),
        stub: false,
      };
    },
  },
  {
    name: "domain",
    delayMs: LONG_MS,
    prepare: async () => {
      const name = `${slug("ud")}.test`;
      const id = await create("/api/admin/domains", { name });
      return {
        url: `/#/administration?tab=domains&domain=${id}`,
        trash: `Supprimer ${name}`,
        toast: `Domaine ${name} supprimé`,
        deletePath: new RegExp(`^/api/admin/domains/${id}$`),
        stub: false,
      };
    },
  },
  {
    name: "alias",
    delayMs: SHORT_MS,
    prepare: async () => {
      const name = slug("ual");
      const address = `${name}@cosmohpi.com`;
      const answer = await root.call(
        "POST",
        "/api/admin/accounts/acc-root/aliases",
        {
          json: { name, domainId: "b" },
        },
      );
      expect(answer.status).toBeLessThan(300);
      return {
        url: "/#/administration?tab=aliases",
        trash: `Supprimer l'alias ${address}`,
        toast: `Alias ${address} supprimé`,
        deletePath: /^\/api\/admin\/accounts\/acc-root\/aliases\/[^/]+$/,
        stub: false,
      };
    },
  },
  {
    name: "group",
    delayMs: SHORT_MS,
    prepare: async () => {
      const name = slug("ug");
      const address = `${name}@cosmohpi.com`;
      const id = await create("/api/admin/groups", { name, domainId: "b" });
      return {
        url: "/#/administration?tab=aliases",
        trash: `Supprimer le groupe ${address}`,
        toast: `Groupe ${address} supprimé`,
        deletePath: new RegExp(`^/api/admin/groups/${id}$`),
        stub: false,
      };
    },
  },
  {
    name: "list",
    delayMs: SHORT_MS,
    prepare: async () => {
      const name = slug("ul");
      const address = `${name}@cosmohpi.com`;
      const id = await create("/api/admin/lists", { name, domainId: "b" });
      return {
        url: "/#/administration?tab=aliases",
        trash: `Supprimer la liste ${address}`,
        toast: `Liste ${address} supprimée`,
        deletePath: new RegExp(`^/api/admin/lists/${id}$`),
        stub: false,
      };
    },
  },
  {
    name: "queue",
    delayMs: SHORT_MS,
    prepare: async () => ({
      url: "/#/administration?tab=queue",
      trash: "Supprimer le message de alice@cosmohpi.com",
      toast: "Message de alice@cosmohpi.com supprimé",
      deletePath: /^\/api\/admin\/queue\/q1$/,
      stub: true,
    }),
  },
];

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

for (const size of UI_WIDTHS) {
  const phone = size.width <= PHONE_MAX_WIDTH;
  for (const site of sites) {
    test(`${site.name}: delete shows Annuler, Annuler restores it, expiry sends one DELETE at ${size.width} px`, async ({
      browser,
    }) => {
      const prepared = await site.prepare();
      const { context, page } = await openApp(browser, size);
      // The clock must be installed before the first navigation to be controlled.
      await page.clock.install();
      const deletes: string[] = [];
      page.on("request", (request) => {
        if (
          request.method() === "DELETE" &&
          prepared.deletePath.test(new URL(request.url()).pathname)
        ) {
          deletes.push(request.url());
        }
      });
      if (prepared.stub) {
        await page.route(
          (url) => prepared.deletePath.test(url.pathname),
          (route) =>
            route.request().method() === "DELETE"
              ? route.fulfill({
                  status: 200,
                  contentType: "application/json",
                  body: "null",
                })
              : route.fallback(),
        );
      }
      await page.goto(prepared.url);
      const trash = page.getByRole("button", {
        name: prepared.trash,
        exact: true,
      });
      const undo = page.getByRole("button", { name: "Annuler", exact: true });

      // 1. The trash icon is red, a 44 px target on a phone, and nothing scrolls sideways.
      await expect(trash).toBeVisible();
      await expect(trash).toHaveClass(/text-destructive/);
      if (phone) {
        const box = (await trash.boundingBox())!;
        expect(box.width).toBeGreaterThanOrEqual(MIN_TARGET_PX);
        expect(box.height).toBeGreaterThanOrEqual(MIN_TARGET_PX);
        expect(box.x + box.width).toBeLessThanOrEqual(size.width);
      }
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        ),
      ).toBeLessThanOrEqual(0);

      // 2. The row goes at once, the toast names it, no dialog, no DELETE.
      await trash.click();
      await expect(
        page.getByText(prepared.toast, { exact: true }),
      ).toBeVisible();
      await expect(trash).toHaveCount(0);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      expect(deletes).toHaveLength(0);

      // 3. Annuler restores the row and no DELETE is ever sent for it.
      await undo.click();
      await expect(trash).toBeVisible();
      await page.clock.fastForward(site.delayMs + 1000);
      expect(deletes).toHaveLength(0);

      // 4. Deleted again: nothing before the delay, exactly one DELETE after it.
      await trash.click();
      await expect(trash).toHaveCount(0);
      await page.clock.fastForward(site.delayMs - 1000);
      expect(deletes).toHaveLength(0);
      await page.clock.fastForward(2000);
      await expect.poll(() => deletes.length).toBe(1);
      await page.clock.fastForward(site.delayMs);
      expect(deletes).toHaveLength(1);

      await context.close();
    });
  }
}
