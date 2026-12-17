import { expect, test } from "@playwright/test";
import { actors, unique } from "./support.ts";
import { mainNav, signedInContext } from "./ui.ts";

// Ported from e2e/bulkContactTags.spec.ts: a tag created from the bulk dialog
// lands on every selected contact. Desktop only, as before.

const people = actors();

test("user adds a tag to several contacts", async ({ browser }) => {
  const tag = unique("Etiquette en lot");
  const tagName = `Prospect ${tag}`;
  const lastNames = [`${tag} Lovelace`, `${tag} Hopper`];
  for (const [first, last, title] of [
    ["Ada", lastNames[0], "CTO"],
    ["Grace", lastNames[1], "Rear Admiral"],
  ]) {
    const made = await people.a.post("/api/contacts", {
      first_name: first,
      last_name: last,
      title,
      email_jsonb: [],
    });
    expect(made.status).toBe(201);
  }

  const context = await signedInContext(browser, "a");
  const page = await context.newPage();
  await page.goto("/#/contacts");
  await expect(page).toHaveTitle(/COSMO CRM/);
  await expect(
    mainNav(page).getByRole("link", { name: "Contacts" }),
  ).toBeVisible();
  await page
    .getByRole("searchbox", { name: "Rechercher un contact" })
    .fill(tag);
  await expect(page.getByText(`Ada ${lastNames[0]}`)).toBeVisible();
  await expect(page.getByText(`Grace ${lastNames[1]}`)).toBeVisible();

  await page
    .getByRole("checkbox", { name: `Sélectionner Ada ${lastNames[0]}` })
    .click();
  await page.getByRole("button", { name: /tout sélectionner/i }).click();

  await page.getByRole("button", { name: "Étiqueter" }).click();
  await page
    .getByRole("button", { name: "Créer une nouvelle étiquette" })
    .click();
  await page.getByLabel("Nom de l'étiquette").fill(tagName);
  await page.getByRole("button", { name: "Enregistrer" }).click();

  await expect(page.getByText("Étiquette ajoutée à 2 contacts")).toBeVisible();
  // Optimistic UI: dismissing the toast fires the request behind it.
  await page.getByLabel("Fermer la notification").first().click();
  await page.waitForLoadState("networkidle");
  for (const [first, last] of [
    ["Grace", lastNames[1]],
    ["Ada", lastNames[0]],
  ]) {
    await expect(
      page.getByText(`${first} ${last}`).locator("xpath=ancestor::a[1]"),
    ).toContainText(tagName);
  }
  await context.close();
});
