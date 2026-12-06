import { expect, test, type Browser, type Page } from "@playwright/test";
import {
  actors,
  baseUrl,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";

// UI-32: the Entreprises list and form on a phone. A row shows its counts and a
// short date, the Secteur and Taille fields are listboxes, and a deletion from
// the list is undoable: named toast, row and counter gone at once, Annuler
// brings them back, the DELETE is sent when the toast expires.

test.describe.configure({ mode: "serial" });

const people = actors();
const widths = [360, 390, 430];

async function phone(browser: Browser, width: number) {
  const [name, ...value] = sessionCookies().root.split("=");
  const ctx = await browser.newContext({
    viewport: { width, height: 844 },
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

async function findRow(page: Page, name: string) {
  await page.goto("/#/companies");
  await page.getByLabel("Rechercher une entreprise").fill(name);
  const row = page.locator("tbody tr", { hasText: name });
  await expect(row).toHaveCount(1);
  return row;
}

async function makeCompany(name: string) {
  const made = await people.root.post("/api/companies", { name });
  expect(made.status).toBe(201);
  return made.json<{ id: number }>().id;
}

for (const width of widths) {
  test.describe(`at ${width} px`, () => {
    test("a row shows its counts and a short date, inside the screen", async ({
      browser,
    }) => {
      const name = unique("Compacte");
      const id = await makeCompany(name);
      for (const last of ["Un", "Deux", "Trois"]) {
        const contact = await people.root.post("/api/contacts", {
          first_name: "Camille",
          last_name: last,
          company_id: id,
          email_jsonb: [],
        });
        expect(contact.status).toBe(201);
      }
      for (const label of ["A", "B"]) {
        const deal = await people.root.post("/api/deals", {
          name: `${name} ${label}`,
          company_id: id,
          stage: "opportunity",
          amount: 1000,
          index: 0,
        });
        expect(deal.status).toBe(201);
      }

      const ctx = await phone(browser, width);
      const page = await ctx.newPage();
      const row = await findRow(page, name);
      await expect(row).toContainText("3 contacts · 2 affaires");
      await expect(row).toContainText(
        /\d{1,2} (janv\.|févr\.|mars|avr\.|mai|juin|juil\.|août|sept\.|oct\.|nov\.|déc\.)/,
      );
      expect(await hscroll(page)).toBeLessThanOrEqual(0);
      await ctx.close();
    });

    test("deleting from the list shows the named toast, Annuler restores, expiry sends the DELETE", async ({
      browser,
    }) => {
      const name = unique("Suppression liste");
      const id = await makeCompany(name);
      const ctx = await phone(browser, width);
      const page = await ctx.newPage();
      const row = await findRow(page, name);
      const title = page.getByRole("heading", { level: 1 });
      await expect(title).toHaveText(/Entreprises.*\b1$/);

      const trash = row.getByRole("button", {
        name: `Supprimer l'entreprise ${name}`,
      });
      const box = (await trash.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);

      // First deletion, undone.
      await trash.click();
      await expect(
        page.getByText(`Entreprise ${name} supprimée`),
      ).toBeVisible();
      await expect(row).toHaveCount(0);
      await expect(title).toHaveText(/Entreprises.*\b0$/);
      await page.getByRole("button", { name: "Annuler" }).click();
      await expect(row).toHaveCount(1);
      await expect(title).toHaveText(/Entreprises.*\b1$/);
      expect((await people.root.get(`/api/companies/${id}`)).status).toBe(200);

      // Second deletion, left to expire.
      const deleted = page.waitForResponse(
        (r) =>
          r.url().endsWith(`/api/companies/${id}`) &&
          r.request().method() === "DELETE" &&
          r.status() < 300,
        { timeout: 20_000 },
      );
      await trash.click();
      await expect(row).toHaveCount(0);
      await deleted;
      expect((await people.root.get(`/api/companies/${id}`)).status).toBe(404);
      await ctx.close();
    });

    test("deleting from the record goes to the list at once, Annuler restores, expiry sends the DELETE", async ({
      browser,
    }) => {
      const name = unique("Suppression fiche");
      const id = await makeCompany(name);
      const ctx = await phone(browser, width);
      const page = await ctx.newPage();
      const deleted = page.waitForResponse(
        (r) =>
          r.url().endsWith(`/api/companies/${id}`) &&
          r.request().method() === "DELETE" &&
          r.status() < 300,
        { timeout: 20_000 },
      );

      // First deletion, undone from the list.
      await page.goto(`/#/companies/${id}/show`);
      await page.getByRole("button", { name: "Supprimer" }).first().click();
      await expect(page).toHaveURL(/#\/companies$/);
      await expect(
        page.getByText(`Entreprise ${name} supprimée`),
      ).toBeVisible();
      await page.getByRole("button", { name: "Annuler" }).click();
      const row = await findRow(page, name);
      await expect(row).toHaveCount(1);
      expect((await people.root.get(`/api/companies/${id}`)).status).toBe(200);

      // Second deletion, left to expire.
      await page.goto(`/#/companies/${id}/show`);
      await page.getByRole("button", { name: "Supprimer" }).first().click();
      // The list keeps the search of the previous visit in its URL.
      await expect(page).toHaveURL(/#\/companies(\?|$)/);
      await deleted;
      expect((await people.root.get(`/api/companies/${id}`)).status).toBe(404);
      await ctx.close();
    });

    test("Secteur and Taille are listboxes, 44 px high, and are saved", async ({
      browser,
    }) => {
      const name = unique("Listes");
      const ctx = await phone(browser, width);
      const page = await ctx.newPage();
      await page.goto("/#/companies/create");
      await page.getByLabel("Nom de l'entreprise").fill(name);
      expect(await page.locator("form select").count()).toBe(0);

      const sector = page.getByRole("combobox", { name: "Secteur" });
      const size = page.getByRole("combobox", { name: "Taille" });
      expect((await sector.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect((await size.boundingBox())!.height).toBeGreaterThanOrEqual(44);

      await sector.click();
      await page.getByRole("option", { name: "Santé" }).click();
      await size.click();
      await page.getByRole("option", { name: "10-49 employés" }).click();
      expect(await hscroll(page)).toBeLessThanOrEqual(0);
      await page.getByRole("button", { name: "Créer une entreprise" }).click();

      await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
      const id = page.url().match(/companies\/(\d+)\/show/)![1];
      const saved = (await people.root.get(`/api/companies/${id}`)).json<{
        sector: string;
        size: number;
      }>();
      expect(saved.sector).toBe("health-care");
      expect(saved.size).toBe(50);
      await ctx.close();
    });
  });
}
