import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { smallTargets } from "../support/uiProbe.ts";
import {
  actors,
  baseUrl,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";

// The side panel of the contact hub (HUB-20): at 1440 px a 320 px column of
// sections (Affaires, Tâches, Notes, Fichiers, Infos) that one icon collapses;
// under 1280 px a sheet; on a phone the sections fill the tabs. Deleting a note
// or a task shows "<objet> supprimé" with « Annuler » and never a dialog.

test.describe.configure({ mode: "serial" });

const people = actors();
const lastName = unique("Hopper hub-side-panel");
const dealName = unique("Affaire hub-side-panel");
const taskText = unique("Relancer hub-side-panel");
const noteText = unique("Rencontre hub-side-panel");
let contactId = 0;

async function sessionContext(
  browser: Browser,
  viewport: { width: number; height: number },
): Promise<BrowserContext> {
  const [name, ...value] = sessionCookies().a.split("=");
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

const noDialog = (page: Page) =>
  expect(page.getByRole("dialog")).toHaveCount(0);

test.beforeAll(async () => {
  const grace = await people.a.post("/api/contacts", {
    first_name: "Grace",
    last_name: lastName,
    email_jsonb: [],
    phone_jsonb: [{ number: "01 23 45 67 89", type: "Work" }],
  });
  expect(grace.status).toBe(201);
  contactId = grace.json<{ id: number }>().id;
  const deal = await people.a.post("/api/deals", {
    name: dealName,
    stage: "opportunity",
    amount: 1000,
    index: 0,
    contact_ids: [contactId],
  });
  expect(deal.status).toBe(201);
  const task = await people.a.post("/api/tasks", {
    contact_id: contactId,
    type: "none",
    text: taskText,
    due_date: new Date(Date.now() + 2 * 86_400_000).toISOString(),
  });
  expect(task.status).toBe(201);
  const note = await people.a.post("/api/contact_notes", {
    contact_id: contactId,
    text: noteText,
    date: new Date().toISOString(),
  });
  expect(note.status).toBe(201);
});

test("at 1440 px the column lists the five sections and collapses to one icon", async ({
  browser,
}) => {
  const ctx = await sessionContext(browser, { width: 1440, height: 900 });
  const page = await ctx.newPage();
  await page.goto(`/#/contacts/${contactId}/show`);

  const panel = page.getByRole("complementary", { name: "Panneau du contact" });
  await expect(panel).toBeVisible();
  for (const name of ["Affaires", "Tâches", "Notes", "Fichiers", "Infos"]) {
    await expect(panel.getByRole("heading", { name, level: 2 })).toBeVisible();
  }
  await expect(panel.getByText(dealName)).toBeVisible();
  await expect(panel.getByText("Opportunité")).toBeVisible();
  await expect(panel.getByText(taskText)).toBeVisible();
  await expect(panel.getByText(noteText)).toBeVisible();
  await expect(panel.getByText("Aucun fichier pour ce contact.")).toBeVisible();
  await expect(
    panel.getByRole("link", { name: "01 23 45 67 89" }),
  ).toHaveAttribute("href", "tel:0123456789");

  const layout = await page.evaluate(() => {
    const side = document.querySelector("main aside") as HTMLElement;
    return {
      side: side.getBoundingClientRect().width,
      edge: getComputedStyle(side).borderLeftWidth,
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    };
  });
  expect(layout).toMatchObject({ side: 320, edge: "1px" });
  expect(layout.scrollWidth).toBe(layout.clientWidth);

  await panel.getByRole("button", { name: "Masquer le panneau" }).click();
  await expect(panel).toHaveCount(0);
  await page.getByRole("button", { name: "Afficher le panneau" }).click();
  await expect(panel).toBeVisible();
  await ctx.close();
});

test("the plus icon of Affaires opens the deal form with this contact chosen", async ({
  browser,
}) => {
  const ctx = await sessionContext(browser, { width: 1440, height: 900 });
  const page = await ctx.newPage();
  await page.goto(`/#/contacts/${contactId}/show`);

  await page
    .getByRole("complementary", { name: "Panneau du contact" })
    .getByRole("link", { name: "Ajouter une affaire" })
    .click();

  await expect(page).toHaveURL(/#\/deals\/create$/);
  await expect(
    page
      .getByRole("dialog")
      .getByRole("button", { name: `Retirer Grace ${lastName}` }),
  ).toBeVisible();
  await ctx.close();
});

test("deleting a task or a note shows a named toast with Annuler and no dialog", async ({
  browser,
}) => {
  const ctx = await sessionContext(browser, { width: 1440, height: 900 });
  const page = await ctx.newPage();
  await page.goto(`/#/contacts/${contactId}/show`);
  const panel = page.getByRole("complementary", { name: "Panneau du contact" });

  await panel.getByRole("button", { name: "Supprimer la tâche" }).click();
  await expect(page.getByText("Tâche supprimée")).toBeVisible();
  await expect(panel.getByText(taskText)).toHaveCount(0);
  await noDialog(page);
  await page.getByRole("button", { name: "Annuler" }).click();
  await expect(panel.getByText(taskText)).toBeVisible();
  // The toast leaves before the next one is raised.
  await expect(page.getByText("Tâche supprimée")).toHaveCount(0);

  await panel.getByRole("button", { name: "Supprimer la note" }).click();
  await expect(page.getByText("Note supprimée")).toBeVisible();
  await expect(panel.getByText(noteText)).toHaveCount(0);
  await noDialog(page);
  await page.getByRole("button", { name: "Annuler" }).click();
  await expect(panel.getByText(noteText)).toBeVisible();
  await ctx.close();
});

test("a task is checked in place with Annuler", async ({ browser }) => {
  const ctx = await sessionContext(browser, { width: 1440, height: 900 });
  const page = await ctx.newPage();
  await page.goto(`/#/contacts/${contactId}/show`);
  const panel = page.getByRole("complementary", { name: "Panneau du contact" });

  await panel
    .getByRole("checkbox", { name: new RegExp(`${taskText}.*terminée`) })
    .click();
  await expect(page.getByText("Tâche terminée")).toBeVisible();
  await expect(panel.getByText(taskText)).toHaveCSS(
    "text-decoration-line",
    "line-through",
  );
  await page.getByRole("button", { name: "Annuler" }).click();
  await expect(panel.getByText(taskText)).toHaveCSS(
    "text-decoration-line",
    "none",
  );
  await ctx.close();
});

test("a phone number is edited in place", async ({ browser }) => {
  const ctx = await sessionContext(browser, { width: 1440, height: 900 });
  const page = await ctx.newPage();
  await page.goto(`/#/contacts/${contactId}/show`);
  const panel = page.getByRole("complementary", { name: "Panneau du contact" });

  await panel.getByRole("button", { name: "Modifier le téléphone" }).click();
  const field = panel.getByRole("textbox", { name: "Téléphone" });
  await field.fill("07 00 00 00 01");
  await field.press("Enter");

  await expect(
    panel.getByRole("link", { name: "07 00 00 00 01" }),
  ).toHaveAttribute("href", "tel:0700000001");
  const saved = await people.a.get(`/api/contacts/${contactId}`);
  expect(
    saved.json<{ phone_jsonb: { number: string }[] }>().phone_jsonb[0].number,
  ).toBe("07 00 00 00 01");
  await ctx.close();
});

test("under 1280 px the column is gone and an icon opens the sections in a sheet", async ({
  browser,
}) => {
  const ctx = await sessionContext(browser, { width: 1100, height: 800 });
  const page = await ctx.newPage();
  await page.goto(`/#/contacts/${contactId}/show`);

  await expect(
    page.getByRole("complementary", { name: "Panneau du contact" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Afficher le panneau" }).click();
  const sheet = page.getByRole("dialog", { name: "Panneau du contact" });
  await expect(sheet.getByText(dealName)).toBeVisible();
  await expect(sheet.getByText(taskText)).toBeVisible();
  await ctx.close();
});

for (const width of [360, 390, 430]) {
  test(`on a phone at ${width} px the sections fill the tabs with 44 px targets and no sheet`, async ({
    browser,
  }) => {
    const ctx = await sessionContext(browser, { width, height: 780 });
    const page = await ctx.newPage();
    await page.goto(`/#/contacts/${contactId}/show`);

    await page.getByRole("tab", { name: "Affaires" }).click();
    await expect(page.getByText(dealName)).toBeVisible();
    await page.getByRole("tab", { name: "Tâches" }).click();
    const tasks = page.getByRole("region", { name: "Tâches" });
    await expect(tasks.getByText(taskText)).toBeVisible();
    await expect(
      tasks.getByRole("button", { name: "Ajouter une tâche" }),
    ).toBeVisible();
    await page.getByRole("tab", { name: "Infos" }).click();
    await expect(
      page
        .getByRole("region", { name: "Infos" })
        // Edited by the test before.
        .getByRole("link", { name: "07 00 00 00 01" }),
    ).toBeVisible();

    // Every tab of the phone keeps 44 px targets.
    for (const tab of ["Tâches", "Infos", "Affaires"]) {
      await page.getByRole("tab", { name: tab }).click();
      await expect(page.getByRole("region", { name: tab })).toBeVisible();
      expect(await smallTargets(page)).toEqual([]);
    }
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth ===
          document.documentElement.clientWidth,
      ),
    ).toBe(true);
    await expect(page.locator("main aside")).toHaveCount(0);
    await noDialog(page);
    await ctx.close();
  });
}
