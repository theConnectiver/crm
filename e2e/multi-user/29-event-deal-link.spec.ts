import { expect, test } from "@playwright/test";
import {
  account,
  actors,
  baseUrl,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";

// INT-13: an event created from the Agenda is linked to a deal chosen in the
// form, and the deal sheet lists it. Contacts cannot be written in this
// stack's address book fixture, so the contact chips are covered by the
// component tests of the editor.

const people = actors();
const A = account("a");

test("an event created with a deal chosen shows on the deal sheet", async ({
  browser,
}) => {
  const company = await people.a.post("/api/companies", {
    name: unique("Société event-deal-link"),
  });
  expect(company.status).toBe(201);
  const dealName = unique("Affaire event-deal-link");
  const deal = await people.a.post("/api/deals", {
    name: dealName,
    company_id: company.json<{ id: number }>().id,
    stage: "opportunity",
    amount: 1000,
    index: 0,
  });
  expect(deal.status).toBe(201);
  const dealId = deal.json<{ id: number }>().id;

  const [name, ...value] = sessionCookies().a.split("=");
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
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
  const page = await context.newPage();
  const title = unique("Point affaire");

  await page.goto("/#/calendar");
  await page.getByRole("button", { name: "Nouvel événement" }).click();
  const dialog = page.getByRole("dialog", { name: "Nouvel événement" });
  await dialog.getByLabel("Titre").fill(title);
  await dialog.getByRole("button", { name: "Début", exact: true }).click();
  await page.getByRole("button", { name: "Demain", exact: true }).click();
  await dialog.getByRole("button", { name: "Début", exact: true }).click();
  await dialog.getByRole("combobox", { name: "Affaire" }).click();
  await page.getByRole("option", { name: dealName }).click();
  const saved = page.waitForResponse(
    (r) => r.url().includes("/appointments") && r.request().method() === "POST",
  );
  await dialog.getByRole("button", { name: "Créer l'événement" }).click();
  expect((await saved).status()).toBe(201);

  const listed = await people.a.get(
    `/api/calendar/accounts/${A.id}/appointments?dealId=${dealId}`,
  );
  expect(listed.json<{ title: string; dealId: number }[]>()).toEqual([
    expect.objectContaining({ title, dealId }),
  ]);

  await page.goto(`/#/deals/${dealId}/show`);
  await expect(page.getByRole("heading", { name: "Événements" })).toBeVisible();
  await expect(page.getByText(title)).toBeVisible();
  await context.close();
});
