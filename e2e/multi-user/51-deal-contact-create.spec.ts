import { expect, test } from "@playwright/test";
import { actors, unique } from "./support.ts";
import { signedInContext } from "./ui.ts";

// Ported from e2e/createContactFromDeal.spec.ts: a contact missing from the
// list is created from the deal form, without leaving it. Desktop only.

const people = actors();

test("creates the missing contact without leaving the deal form", async ({
  browser,
}) => {
  const tag = unique("Contact depuis affaire");
  const companyName = `${tag} Smith Corp`;
  const company = await people.a.post("/api/companies", { name: companyName });
  expect(company.status).toBe(201);
  const companyId = company.json<{ id: number }>().id;
  const first = await people.a.post("/api/contacts", {
    first_name: "Jane",
    last_name: `${tag} Smith`,
    title: "CEO",
    company_id: companyId,
    email_jsonb: [],
  });
  expect(first.status).toBe(201);

  const dealName = `${tag} Grande opportunité`;
  const newLast = `${tag} Hopper`;
  const context = await signedInContext(browser, "a");
  const page = await context.newPage();
  await page.goto("/#/deals/create");
  await expect(page).toHaveTitle(/COSMO CRM/);

  // "Lié à" keeps this scoped to the deal form once the contact sheet opens
  const dealForm = page.getByRole("dialog").filter({ hasText: "Lié à" });
  await dealForm.getByRole("textbox", { name: "Nom" }).fill(dealName);
  await dealForm.getByRole("combobox", { name: "Entreprise" }).click();
  await page.getByRole("option", { name: companyName }).click();

  // Grace is not in the contact list yet; contacts is the form's first autocomplete
  // The field is a combobox trigger; its popover holds the search box.
  await dealForm.getByRole("combobox", { name: "Contacts" }).click();
  await page
    .getByRole("searchbox", { name: "Rechercher" })
    .fill(`Grace ${newLast}`);
  const create = page.getByRole("option", {
    name: `Créer Grace ${newLast}`,
  });
  await expect(create).toBeVisible();
  await create.click();

  // the creation form opens, prefilled from what was typed and from the deal
  const contactSheet = page.getByRole("dialog", { name: "Nouveau contact" });
  await expect(contactSheet.getByLabel("Prénom")).toHaveValue("Grace");
  await expect(
    contactSheet.getByRole("textbox", { name: "Nom", exact: true }),
  ).toHaveValue(newLast);
  await expect(
    contactSheet.getByRole("combobox", { name: "Entreprise" }),
  ).toContainText(companyName);

  await contactSheet
    .getByRole("button", { name: "Enregistrer", exact: true })
    .click();

  // the deal form is still there, with the new contact selected
  await expect(contactSheet).toBeHidden();
  await expect(
    dealForm.getByText(`Grace ${newLast}`, { exact: true }),
  ).toBeVisible();

  const saved = page.waitForResponse(
    (r) => r.url().endsWith("/api/deals") && r.request().method() === "POST",
  );
  await dealForm
    .getByRole("button", { name: "Enregistrer", exact: true })
    .click();
  expect((await saved).status()).toBe(201);

  // the link survives the deal being saved
  await page.getByText(dealName).click();
  await expect(
    page.getByRole("link", { name: `Grace ${newLast}` }),
  ).toBeVisible();
  await context.close();
});
