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
  PHONE_MAX_WIDTH,
  UI_WIDTHS,
  hasEdgeAndShadow,
  overlayStyle,
  resolveColour,
  smallTargets,
  type SmallTarget,
} from "../support/uiProbe.ts";

// UI-01 (design tokens and overlays), measured in the real app at 360, 390,
// 430 and 1440 px, light and dark: the open dropdown, dialog and toast (the popover is covered by the component test src/components/ui/overlays.test.tsx: no popover shows on a screen without data)
// each have a 1 px edge and a shadow; the focus outline is the brand colour on
// five routes; no interactive element is under 44 px below 768 px.

test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 10_000 });

const people = actors();
const SCHEMES = ["light", "dark"] as const;
const ROUTES = [
  "/settings",
  "/contacts",
  "/tags",
  "/tasks",
  "/devices",
] as const;

async function openApp(
  browser: Browser,
  size: { width: number; height: number },
  colorScheme: "light" | "dark",
): Promise<{ context: BrowserContext; page: Page }> {
  const [name, ...value] = sessionCookies().root.split("=");
  const context = await browser.newContext({
    viewport: size,
    isMobile: size.width <= PHONE_MAX_WIDTH,
    hasTouch: size.width <= PHONE_MAX_WIDTH,
    locale: "fr-FR",
    colorScheme,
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

const expectEdgeAndShadow = async (page: Page, selector: string) => {
  const edge = await overlayStyle(page, selector);
  expect(hasEdgeAndShadow(edge), `${selector} ${JSON.stringify(edge)}`).toBe(
    true,
  );
};

for (const size of UI_WIDTHS) {
  for (const scheme of SCHEMES) {
    test(`open overlays have a 1 px edge and a shadow at ${size.width} px, ${scheme}`, async ({
      browser,
    }) => {
      const { context, page } = await openApp(browser, size, scheme);
      const tag = unique("Étiquette ui-tokens");
      const created = await people.root.post("/api/tags", {
        name: tag,
        color: "#5d55d6",
      });
      expect(created.status).toBeLessThan(300);

      await page.goto("/#/tags");
      await expect(page.getByText(tag, { exact: true })).toBeVisible();
      await expect(page.locator("html")).toHaveClass(
        scheme === "dark" ? /dark/ : /light/,
      );

      // Toast: deleting a tag shows a notice with Annuler.
      await page
        .getByRole("button", { name: `Supprimer l'étiquette ${tag}` })
        .click();
      // Deleting asks first (0403a166): confirm in the dialog.
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Supprimer", exact: true })
        .click();
      await expect(page.locator("[data-sonner-toast]").first()).toBeVisible();
      await expectEdgeAndShadow(page, "[data-sonner-toast]");

      // Dropdown: the account menu.
      await page.getByRole("button", { name: "Menu du compte" }).click();
      await expect(
        page.locator('[data-slot="dropdown-menu-content"]'),
      ).toBeVisible();
      await expectEdgeAndShadow(page, '[data-slot="dropdown-menu-content"]');
      await page.keyboard.press("Escape");

      // Dialog: the new tag form.
      await page.getByRole("button", { name: "Nouvelle étiquette" }).click();
      await expect(page.locator('[data-slot="dialog-content"]')).toBeVisible();
      await expectEdgeAndShadow(page, '[data-slot="dialog-content"]');
      await page.keyboard.press("Escape");

      await context.close();
    });
  }
}

for (const width of [390, 1440]) {
  for (const scheme of SCHEMES) {
    test(`the focus outline is the brand colour on 5 routes at ${width} px, ${scheme}`, async ({
      browser,
    }) => {
      const size = UI_WIDTHS.find((entry) => entry.width === width)!;
      const { context, page } = await openApp(browser, size, scheme);
      for (const route of ROUTES) {
        await page.goto(`/#${route}`);
        await page.waitForLoadState("networkidle");
        const brand = await resolveColour(page, "var(--brand)");
        // Tab until a control shows a focus ring (the skip link comes first).
        let outline: { color: string; width: number } | null = null;
        for (let press = 0; press < 12 && !outline; press += 1) {
          await page.keyboard.press("Tab");
          outline = await page.evaluate(() => {
            const el = document.activeElement;
            if (!el || el === document.body) return null;
            const style = getComputedStyle(el);
            return el.matches(":focus-visible") &&
              Number.parseFloat(style.outlineWidth) > 0
              ? { color: style.outlineColor, width: 0 }
              : null;
          });
        }
        expect(outline, route).not.toBeNull();
        expect(outline!.color, route).toBe(brand);
      }
      await context.close();
    });
  }
}

// Offenders the probe still finds, each owned by the parcel that rebuilds the
// element (docs/MISSION.md Domain 28). The probe itself is never relaxed: an
// entry only lists what is already known, and a new offender fails the run.
const KNOWN_OFFENDERS: { route: string; label: RegExp; parcel: string }[] = [];

for (const size of UI_WIDTHS.filter(
  (entry) => entry.width <= PHONE_MAX_WIDTH,
)) {
  for (const scheme of SCHEMES) {
    test(`no interactive element is under 44 px at ${size.width} px, ${scheme}`, async ({
      browser,
    }) => {
      const { context, page } = await openApp(browser, size, scheme);
      const unknown: string[] = [];
      for (const route of ROUTES) {
        await page.goto(`/#${route}`);
        await page.waitForLoadState("networkidle");
        const small: SmallTarget[] = await smallTargets(page);
        for (const target of small) {
          const owned = KNOWN_OFFENDERS.some(
            (entry) => entry.route === route && entry.label.test(target.label),
          );
          if (!owned)
            unknown.push(
              `${route} ${target.label} ${target.width}x${target.height}`,
            );
        }
      }
      expect(unknown).toEqual([]);
      await context.close();
    });
  }
}

test("the probe reports a 20 px button below 768 px and ignores a 44 px one", async ({
  browser,
}) => {
  const { context, page } = await openApp(browser, UI_WIDTHS[1], "light");
  await page.goto("/#/settings");
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => {
    for (const [label, size] of [
      ["probe small", 20],
      ["probe large", 44],
    ] as const) {
      const button = document.createElement("button");
      button.setAttribute("aria-label", label);
      button.style.cssText = `position:fixed;top:100px;left:10px;width:${size}px;height:${size}px`;
      document.body.append(button);
    }
  });
  const labels = (await smallTargets(page)).map((entry) => entry.label);
  expect(labels.some((label) => label.includes("probe small"))).toBe(true);
  expect(labels.some((label) => label.includes("probe large"))).toBe(false);
  await context.close();
});

test("form fields render at 16 px or more below 768 px so iOS does not zoom", async ({
  browser,
}) => {
  const { context, page } = await openApp(browser, UI_WIDTHS[1], "light");
  await page.goto("/#/tags");
  await page.getByRole("button", { name: "Nouvelle étiquette" }).click();
  const field = page
    .locator('[data-slot="dialog-content"]')
    .locator("input")
    .first();
  await expect(field).toBeVisible();
  const size = await field.evaluate((el) =>
    Number.parseFloat(getComputedStyle(el).fontSize),
  );
  expect(size).toBeGreaterThanOrEqual(16);
  await context.close();
});
