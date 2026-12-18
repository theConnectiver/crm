import {
  expect,
  test,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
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

// Each Base UI select leaves its closed list in the DOM for a moment, so the
// option is looked up in the list this very trigger controls.
async function choose(trigger: Locator, option: string, exact = false) {
  await trigger.click();
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  const listId = await trigger.getAttribute("aria-controls");
  await page
    .locator(`[id="${listId}"]`)
    .getByRole("option", { name: option, exact })
    .click();
}

// The renamed headers are recognised on their own: check the mapping step shows them.
async function mapRenamedColumns() {
  await expect(page.locator("#map-first_name")).toContainText("Prénom");
  await expect(page.locator("#map-last_name")).toContainText("Nom");
  await expect(page.locator("#map-email_work")).toContainText("Courriel");
}

async function startImport(tag: string, email: string) {
  await page.goto("/#/import?resource=contacts");
  // A second import in the same page: going to the same hash keeps the screen
  // mounted with the previous file's state, so start from a fresh load.
  await page.reload();
  await page.locator('input[type="file"]').setInputFiles({
    name: "contacts.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      `Prénom,Nom,Courriel\nCamille,${tag},${email}\nLouis,${tag},autre-${email}\n`,
    ),
  });
  await mapRenamedColumns();
  await expect(page.getByText("Doublons possibles")).toBeVisible();
  await expect(page.getByText(/Même adresse e-mail/)).toBeVisible();
}

async function seedCamille() {
  const tag = unique("imp").replace(/[^a-z0-9]/gi, "");
  const email = `${tag}@exemple.fr`;
  const made = await people.root.post("/api/contacts", {
    first_name: "Camille",
    last_name: tag,
    email_jsonb: [{ email, type: "Work" }],
  });
  expect(made.status).toBeLessThan(300);
  return { tag, email };
}

async function countByLastName(tag: string, firstName: string) {
  const answer = await people.root.get("/api/contacts?limit=1000");
  expect(answer.status).toBe(200);
  const pattern = new RegExp(
    `"first_name":"${firstName}","last_name":"${tag}"`,
    "g",
  );
  return (answer.text.match(pattern) ?? []).length;
}

test("a CSV with renamed columns is mapped and a duplicate defaults to skip", async () => {
  const { tag, email } = await seedCamille();
  await startImport(tag, email);

  await expect(
    page.getByRole("combobox", { name: `Choix pour Camille ${tag}` }),
  ).toContainText("Ignorer cette ligne");
  await page.getByRole("button", { name: "Importer", exact: true }).click();

  await expect.poll(() => countByLastName(tag, "Louis")).toBe(1);
  expect(await countByLastName(tag, "Camille")).toBe(1);
});

test("choosing to create a flagged duplicate creates it", async () => {
  const { tag, email } = await seedCamille();
  await startImport(tag, email);

  await choose(
    page.getByRole("combobox", { name: `Choix pour Camille ${tag}` }),
    "Créer quand même",
  );
  await page.getByRole("button", { name: "Importer", exact: true }).click();

  await expect.poll(() => countByLastName(tag, "Camille")).toBe(2);
  expect(await countByLastName(tag, "Louis")).toBe(1);
});
