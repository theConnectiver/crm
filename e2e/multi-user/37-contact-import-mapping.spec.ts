import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import {
  actors,
  baseUrl,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";

// CRM-4: contact import maps renamed columns and flags duplicates, as root.

test.describe.configure({ mode: "serial" });

const people = actors();
let context: BrowserContext;
let page: Page;

test.beforeAll(async ({ browser }) => {
  context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    extraHTTPHeaders: { "x-forwarded-for": freshAddress() },
  });
  const [name, ...value] = sessionCookies().root.split("=");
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
  page = await context.newPage();
});

test.afterAll(async () => {
  await context.close();
});

test("a CSV with renamed columns is mapped and a duplicate is flagged", async () => {
  const tag = unique("imp").replace(/[^a-z0-9]/gi, "");
  const email = `${tag}@exemple.fr`;
  const made = await people.root.post("/api/contacts", {
    first_name: "Camille",
    last_name: tag,
    email_jsonb: [{ email, type: "Work" }],
  });
  expect(made.status).toBeLessThan(300);

  await page.goto("/#/import?resource=contacts");
  await page.locator('input[type="file"]').setInputFiles({
    name: "contacts.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      `Prénom,Nom,Courriel\nCamille,${tag},${email}\nLouis,${tag},autre-${email}\n`,
    ),
  });
  await page.getByLabel("Prénom").first().waitFor();
  await page.locator("#map-first_name").click();
  await page.getByRole("option", { name: "Prénom" }).click();
  await page.locator("#map-last_name").click();
  await page.getByRole("option", { name: "Nom", exact: true }).click();
  await page.locator("#map-email_work").click();
  await page.getByRole("option", { name: "Courriel" }).click();

  await expect(page.getByText("Doublons possibles")).toBeVisible();
  await expect(page.getByText("Même adresse e-mail")).toBeVisible();
});
