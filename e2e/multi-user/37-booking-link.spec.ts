import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import {
  account,
  actors,
  baseUrl,
  freshAddress,
  sessionCookies,
} from "./support.ts";

// The public booking link (CAL-2): the owner creates and revokes it from the
// Appareils screen; a visitor with no session books a free slot on a phone-sized
// screen; a revoked link no longer works. Free/busy conflicts (a taken slot is
// refused) are covered by server/test/booking-link.test.ts.

test.describe.configure({ mode: "serial" });

const people = actors();
const A = account("a");
let owner: BrowserContext;
let visitor: BrowserContext;
let ownerPage: Page;
let link = "";

test.beforeAll(async ({ browser }) => {
  owner = await browser.newContext({
    viewport: { width: 390, height: 844 },
    extraHTTPHeaders: { "x-forwarded-for": freshAddress() },
  });
  const [name, ...value] = sessionCookies().a.split("=");
  await owner.addCookies([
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
  ownerPage = await owner.newPage();
  visitor = await browser.newContext({
    viewport: { width: 390, height: 844 },
    extraHTTPHeaders: { "x-forwarded-for": freshAddress() },
  });
});

test.afterAll(async () => {
  await owner.close();
  await visitor.close();
});

test("the owner creates the booking link from the calendar tab and sees it once", async () => {
  await ownerPage.goto("/#/devices?tab=ics");
  await ownerPage
    .getByLabel("Nom affiché aux visiteurs")
    .fill("Appel découverte");
  await ownerPage
    .getByRole("button", { name: "Créer le lien de réservation" })
    .click();

  const shown = ownerPage.getByTestId("booking-link");
  await expect(shown).toContainText("/book/bk_");
  link = new URL((await shown.textContent()) ?? "").pathname;
  await expect(
    ownerPage.getByRole("button", { name: "Révoquer le lien de réservation" }),
  ).toBeVisible();
});

test("a visitor with no session books a free slot", async () => {
  const page = await visitor.newPage();
  await page.goto(link);
  await expect(
    page.getByRole("heading", { name: "Appel découverte" }),
  ).toBeVisible();

  await page.getByRole("radio").first().check({ force: true });
  await page.getByLabel("Votre nom").fill("Camille Martin");
  await page
    .getByLabel("Votre adresse e-mail")
    .fill("camille.martin@exemple.fr");
  await page.getByRole("button", { name: "Réserver ce créneau" }).click();

  await expect(page.getByText("Votre rendez-vous est réservé")).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);

  const list = await people.a.get(
    `/api/calendar/accounts/${A.id}/appointments`,
  );
  expect(list.text).toContain("Appel découverte - Camille Martin");
});

test("the public answer never carries event titles or attendees", async () => {
  const token = link.replace("/book/", "");
  const answer = await people.a.get(`/api/booking/${token}`, {
    anonymous: true,
  });
  expect(answer.status).toBe(200);
  expect(Object.keys(answer.json<object>()).sort()).toEqual([
    "durationMinutes",
    "slots",
    "timeZone",
    "title",
  ]);
});

test("once revoked, the link stops working for visitors", async () => {
  await ownerPage
    .getByRole("button", { name: "Révoquer le lien de réservation" })
    .click();
  await expect(ownerPage.getByText("Aucun lien actif.").last()).toBeVisible();

  const page = await visitor.newPage();
  await page.goto(link);
  await expect(page.getByRole("alert")).toContainText("n'est plus valable");
});
