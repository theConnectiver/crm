import { expect, test, type Browser, type Page } from "@playwright/test";
import {
  actors,
  baseUrl,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";

// Phone fixes for forms and lists (MOB-C), measured at 390 and 360 px:
// 44 px touch areas on checkboxes (M02) and on the contact card fields (M03),
// one focus outline on the task form (M07), a drawer that starts at the top
// (M08), an undoable tag deletion (M09), the Antispam tables and tabs inside
// the screen (M10, M11), the collapsed filters laid out as nothing (M12), a long
// name that wraps (M13) and the company logo of the contact record named by a tooltip (M14).

test.describe.configure({ mode: "serial" });

const people = actors();
const tagName = unique("Étiquette mobile-forms-lists");
const longLast = unique("Dubois-Lefèvre-Montgomery");
let contactId = 0;

async function phone(browser: Browser, width: number) {
  const [name, ...value] = sessionCookies().root.split("=");
  const ctx = await browser.newContext({
    viewport: { width, height: 780 },
    isMobile: true,
    hasTouch: true,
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

const hscroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test.beforeAll(async () => {
  const tag = await people.root.post("/api/tags", {
    name: tagName,
    color: "#bcd4e6",
  });
  expect(tag.status).toBe(201);
  const company = await people.root.post("/api/companies", {
    name: unique("Acme mobile-forms-lists"),
  });
  expect(company.status).toBe(201);
  const deal = await people.root.post("/api/deals", {
    name: unique("Affaire mobile-forms-lists"),
    company_id: company.json<{ id: number }>().id,
    stage: "opportunity",
    amount: 1000,
    index: 0,
  });
  expect(deal.status).toBe(201);
  const contact = await people.root.post("/api/contacts", {
    first_name: "Camille",
    last_name: longLast,
    title: "Gérante",
    company_id: company.json<{ id: number }>().id,
    email_jsonb: [],
  });
  expect(contact.status).toBe(201);
  contactId = contact.json<{ id: number }>().id;
});

for (const width of [390, 360]) {
  test.describe(`at ${width} px`, () => {
    test("M02: a checkbox keeps its size and its label is a 44 px target", async ({
      browser,
    }) => {
      const ctx = await phone(browser, width);
      const page = await ctx.newPage();
      // The antispam settings use switches since the autosave rework (their
      // 44 px rows are covered by 09-system-screen), so the real checkboxes
      // left are the auto-reply ones.
      for (const address of ["/#/settings?tab=auto_reply"]) {
        await page.goto(address);
        const boxes = page.locator("main input[type=checkbox]");
        await expect(boxes.first()).toBeVisible();
        for (const box of await boxes.all()) {
          const input = (await box.boundingBox())!;
          expect(input.width).toBeGreaterThanOrEqual(20);
          const label = (await box
            .locator("xpath=ancestor::label[1]")
            .boundingBox())!;
          expect(label.height).toBeGreaterThanOrEqual(44);
          expect(label.width).toBeGreaterThanOrEqual(44);
        }
      }
      await ctx.close();
    });

    test("M03: the contact card fields are 44 px high", async ({ browser }) => {
      const ctx = await phone(browser, width);
      const page = await ctx.newPage();
      await page.goto("/#/contacts");
      // The edit action is an icon: it is named by its aria-label (17837983).
      const edit = page.getByRole("button", {
        name: new RegExp(`^Modifier le contact .*${longLast}$`),
      });
      await expect(edit).toHaveCount(1);
      await edit.click();
      const field = page.getByRole("textbox", { name: "Prénom" });
      await expect(field).toBeVisible();
      expect((await field.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(
        (await field.locator("xpath=..").boundingBox())!.height,
      ).toBeGreaterThanOrEqual(44);
      await ctx.close();
    });

    test("M07 and M08: the task drawer has one outline, the tag drawer starts at the top", async ({
      browser,
    }) => {
      const ctx = await phone(browser, width);
      const page = await ctx.newPage();
      await page.goto("/#/tasks");
      await page.getByRole("button", { name: "Nouvelle tâche" }).click();
      await page.getByLabel("Description").focus();
      const outlines = await page.evaluate(() => {
        const field = document.activeElement as HTMLElement;
        const out: string[] = [];
        for (
          let node: HTMLElement | null = field;
          node && node.tagName !== "BODY";
          node = node.parentElement
        ) {
          const style = getComputedStyle(node);
          if (style.outlineStyle !== "none" && parseFloat(style.outlineWidth))
            out.push(`${node.tagName}.${node.getAttribute("data-slot")}`);
        }
        return out;
      });
      expect(outlines).toHaveLength(1);
      await page.keyboard.press("Escape");

      await page.goto("/#/tags");
      await page.getByRole("button", { name: "Nouvelle étiquette" }).click();
      const title = page.getByRole("heading", {
        name: "Créer une nouvelle étiquette",
      });
      await expect(title).toBeVisible();
      const gap =
        (await page.getByLabel("Nom de l'étiquette").boundingBox())!.y -
        (await title.boundingBox())!.y;
      expect(gap).toBeLessThan(120);
      await ctx.close();
    });

    test("M09: deleting a tag shows a notice with Annuler, and Annuler brings it back", async ({
      browser,
    }) => {
      const ctx = await phone(browser, width);
      const page = await ctx.newPage();
      await page.goto("/#/tags");
      await page
        .getByRole("button", { name: `Supprimer l'étiquette ${tagName}` })
        .click();
      // Deleting asks first (0403a166): confirm in the dialog.
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Supprimer", exact: true })
        .click();
      await expect(page.getByText("Étiquette supprimée")).toBeVisible();
      await expect(page.getByText(tagName, { exact: true })).toHaveCount(0);
      await page.getByRole("button", { name: "Annuler" }).click();
      await expect(page.getByText(tagName, { exact: true })).toBeVisible();
      await ctx.close();
    });

    test("M10 and M11: the Antispam tabs and tables stay inside the screen", async ({
      browser,
    }) => {
      const ctx = await phone(browser, width);
      const page = await ctx.newPage();
      await page.goto("/#/system");
      await expect(page.getByRole("tab").first()).toBeVisible();
      for (const tab of await page.getByRole("tab").all()) {
        const box = (await tab.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
      }
      expect(await hscroll(page)).toBeLessThanOrEqual(0);
      const cells = await page
        .locator("main td:visible, main th:visible")
        .all();
      for (const cell of cells) {
        const box = (await cell.boundingBox())!;
        expect(box.x + box.width).toBeLessThanOrEqual(width);
      }
      await ctx.close();
    });

    test("M12: the collapsed filters take no room and overlap nothing", async ({
      browser,
    }) => {
      const ctx = await phone(browser, width);
      const page = await ctx.newPage();
      // The deals board replaced its collapsible panel with filter chips
      // (UI-30): nothing to collapse there, only the page must not scroll.
      await page.goto("/#/deals");
      await expect(
        page.getByRole("heading", { level: 1, name: /^Affaires/ }),
      ).toBeVisible();
      await expect(page.locator("details")).toHaveCount(0);
      expect(await hscroll(page)).toBeLessThanOrEqual(0);
      const heading = page.getByRole("heading", {
        level: 1,
        name: /^Affaires/,
      });
      const chipRow = page
        .locator('[role="group"]')
        .filter({ has: page.locator('[data-slot="chip"]') })
        .first();
      await expect(chipRow).toBeVisible();
      const chips = chipRow.getByRole("button");
      expect(await chips.count()).toBeGreaterThan(0);
      const rowBox = (await chipRow.boundingBox())!;
      const headingBox = (await heading.boundingBox())!;
      // below the heading, inside the viewport width, above the list
      expect(rowBox.y).toBeGreaterThanOrEqual(headingBox.y + headingBox.height);
      expect(rowBox.x + rowBox.width).toBeLessThanOrEqual(width);
      // At phone widths the board is the stage tab strip (DealListContent).
      const list = page.getByRole("tablist").first();
      await expect(list).toBeVisible();
      const listBox = (await list.boundingBox())!;
      const intersects = (
        a: { x: number; y: number; width: number; height: number },
        b: { x: number; y: number; width: number; height: number },
      ) =>
        a.x < b.x + b.width &&
        b.x < a.x + a.width &&
        a.y < b.y + b.height &&
        b.y < a.y + a.height;
      expect(listBox.y).toBeGreaterThanOrEqual(rowBox.y + rowBox.height);
      expect(intersects(listBox, headingBox)).toBe(false);
      expect(intersects(listBox, rowBox)).toBe(false);
      for (const chip of await chips.all()) {
        if (!(await chip.isVisible())) continue;
        expect((await chip.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
      for (const address of ["/#/companies"]) {
        await page.goto(address);
        const filters = page.locator("details", {
          has: page.locator("summary", { hasText: "Filtres" }),
        });
        await expect(filters).toHaveCount(1);
        // closed: the summary alone, no 12 px gap left for the hidden content
        await expect
          .poll(async () =>
            Math.round((await filters.boundingBox())?.height ?? 999),
          )
          .toBeLessThanOrEqual(44);
        const shown = await filters.evaluate((node) =>
          [...node.children]
            .filter((child) => child.tagName !== "SUMMARY")
            .map((child) => getComputedStyle(child).display)
            .filter((display) => display !== "none"),
        );
        expect(shown).toEqual([]);
        expect(await hscroll(page)).toBeLessThanOrEqual(0);
      }
      await ctx.close();
    });

    test("M13 and M14: a long name wraps in the list and the record logo is named", async ({
      browser,
    }) => {
      const ctx = await phone(browser, width);
      const page = await ctx.newPage();
      await page.goto("/#/contacts");
      const name = page
        .getByRole("link", { name: new RegExp(longLast) })
        .first();
      await expect(name).toBeVisible();
      expect(await hscroll(page)).toBeLessThanOrEqual(0);

      await page.goto(`/#/contacts/${contactId}/show`);
      await expect(
        page.getByRole("heading", { level: 1, name: new RegExp(longLast) }),
      ).toBeVisible();
      // the hub header draws the company once, as a link: no second logo (HUB-15)
      await expect(page.locator('a[aria-hidden="true"][title]')).toHaveCount(0);
      await ctx.close();
    });

    test("M17: the filter sheet keeps clear of the safe areas", async ({
      browser,
    }) => {
      const ctx = await phone(browser, width);
      const page = await ctx.newPage();
      const session = await ctx.newCDPSession(page);
      await session.send("Emulation.setSafeAreaInsetsOverride", {
        insets: { top: 47, bottom: 34, left: 0, right: 0 },
      });
      await page.goto("/#/contacts");
      await page.locator("[data-action=addFilter]").click();
      const sheet = page.getByRole("dialog");
      await expect(sheet).toBeVisible();
      // the sheet slides in: measure once it has stopped
      await expect
        .poll(async () => {
          const title = await sheet.getByRole("heading").first().boundingBox();
          const confirm = await sheet
            .locator("[data-action=confirm]")
            .boundingBox();
          return title && confirm
            ? [title.y >= 47, confirm.y + confirm.height <= 780 - 34]
            : null;
        })
        .toEqual([true, true]);
      await ctx.close();
    });
  });
}
