import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import {
  account,
  actors,
  baseUrl,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";

// The Entreprises screens (UX-Companies), through the page signed in as the
// super-admin: the list shows the 200 seeded rows and loads clean, a company
// is created then edited, and the owner field works. The
// session is the one the global setup stored for root.

test.describe.configure({ mode: "serial" });

type Company = {
  id: number;
  name: string;
  website: string | null;
  owner_id: number | null;
};

const people = actors();
const idInUrl = (p: Page) => p.url().match(/companies\/(\d+)\/show/)![1];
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

test("the list shows the 200 seeded rows, in French, and loads clean", async () => {
  const tag = unique("fixture");
  for (let n = 0; n < 200; n += 1) {
    const made = await people.root.post("/api/companies", {
      name: `${tag} ${String(n).padStart(3, "0")}`,
    });
    expect(made.status).toBe(201);
  }

  const problems: string[] = [];
  page.on(
    "console",
    (m) => m.type() === "error" && problems.push(`console: ${m.text()}`),
  );
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on(
    "response",
    (r) => r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`),
  );
  await page.addInitScript(() =>
    document.addEventListener("securitypolicyviolation", (e) =>
      console.error(`csp: ${e.violatedDirective} ${e.blockedURI}`),
    ),
  );

  await page.goto("/#/companies");
  await expect(
    page.getByRole("heading", { name: /Entreprises/, level: 1 }),
  ).toBeVisible();
  await expect(page.locator("tbody tr")).toHaveCount(200);
  await expect(
    page.getByRole("columnheader", { name: "Responsable" }),
  ).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(problems).toEqual([]);
});

test("a company is created, then edited, from the screens", async () => {
  const name = unique("Société companies-screen");
  await page.goto("/#/companies");
  await page.getByRole("link", { name: "Nouvelle entreprise" }).click();
  await page.getByLabel("Nom de l'entreprise").fill(name);
  await page.getByLabel("Site web").fill("exemple-societe.fr");
  await page.getByRole("button", { name: "Créer une entreprise" }).click();

  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  await expect(page).toHaveURL(/companies\/\d+\/show/);
  const id = idInUrl(page);
  const created = (
    await people.root.get(`/api/companies/${id}`)
  ).json<Company>();
  expect(created.website).toBe("https://exemple-societe.fr");

  await page.getByRole("link", { name: "Modifier l'entreprise" }).click();
  await page.getByLabel("Nom de l'entreprise").fill(`${name} modifiée`);
  // The edit is undoable: it reaches the server once the undo window closes.
  const saved = page.waitForResponse(
    (r) =>
      /\/api\/companies\/\d+$/.test(r.url()) &&
      ["PUT", "PATCH"].includes(r.request().method()) &&
      r.status() === 200,
    { timeout: 20_000 },
  );
  await page.getByRole("button", { name: "Enregistrer" }).click();

  await expect(
    page.getByRole("heading", { name: `${name} modifiée`, level: 1 }),
  ).toBeVisible();
  await saved;
  const after = await people.root.get(`/api/companies/${id}`);
  expect(after.json<Company>().name).toBe(`${name} modifiée`);
});

test("the owner field hands a company to another user", async () => {
  const name = unique("Propriété");
  await page.goto("/#/companies/create");
  await page.getByLabel("Nom de l'entreprise").fill(name);
  await page.getByRole("combobox", { name: "Responsable" }).click();
  await page.getByRole("option", { name: account("a").email }).click();
  await page.getByRole("button", { name: "Créer une entreprise" }).click();

  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  const users = (await people.root.get("/api/users")).json<
    { id: number; email: string }[]
  >();
  const idOfA = users.find((u) => u.email === account("a").email)!.id;
  const made = (
    await people.root.get(`/api/companies/${idInUrl(page)}`)
  ).json<Company>();
  expect(made.owner_id).toBe(idOfA);
});

// L22 (D09-D12): the table fits the page and the record can be edited and
// deleted, at the three widths of the mobile-first rule.
const widths = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
  { width: 360, height: 780 },
];

for (const size of widths) {
  // A phone keeps its queries in localStorage and shows them first after a
  // reload, so each width opens its own context: no earlier list can be shown
  // in place of the one the test has just made.
  test(`the list fits the page and loads clean at ${size.width} px`, async ({
    browser,
  }) => {
    const longName = unique(
      "Boulangerie Dupont et Fils avec un nom d'entreprise particulièrement long pour tester la troncature",
    );
    expect(
      (await people.root.post("/api/companies", { name: longName })).status,
    ).toBe(201);

    const own = await browser.newContext({
      viewport: size,
      extraHTTPHeaders: { "x-forwarded-for": freshAddress() },
    });
    const [cookieName, ...cookieValue] = sessionCookies().root.split("=");
    await own.addCookies([
      {
        name: cookieName,
        value: cookieValue.join("="),
        domain: new URL(baseUrl).hostname,
        path: "/",
        secure: true,
        httpOnly: true,
        sameSite: "Strict",
      },
    ]);
    const view = await own.newPage();
    const problems: string[] = [];
    view.on(
      "console",
      (m) => m.type() === "error" && problems.push(`console: ${m.text()}`),
    );
    view.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
    view.on(
      "response",
      (r) => r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`),
    );
    await view.goto("/#/companies");
    await expect(
      view.getByRole("link", { name: longName }).first(),
    ).toBeVisible();
    await view.waitForLoadState("networkidle");
    const overflow = await view.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    expect(problems).toEqual([]);
    await own.close();
  });

  test(`a company is edited then deleted from its record at ${size.width} px`, async () => {
    const name = unique("Suppression companies-screen");
    const made = await people.root.post("/api/companies", { name });
    expect(made.status).toBe(201);
    const id = (made.json() as Company).id;

    await page.setViewportSize(size);
    try {
      await page.goto(`/#/companies/${id}/show`);
      await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();

      await page.getByRole("link", { name: "Modifier l'entreprise" }).click();
      await expect(page).toHaveURL(new RegExp(`companies/${id}$`));
      await expect(page.getByLabel("Nom de l'entreprise")).toHaveValue(name);
      await page.goto(`/#/companies/${id}/show`);

      // The deletion is undoable: the list shows at once, the DELETE reaches the server once the undo window closes.
      const deleted = page.waitForResponse(
        (r) =>
          r.url().endsWith(`/api/companies/${id}`) &&
          r.request().method() === "DELETE" &&
          r.status() < 300,
        { timeout: 20_000 },
      );
      await page.getByRole("button", { name: "Supprimer" }).click();
      // The user is on the list at once, the toast stays, the DELETE comes later.
      await expect(page).toHaveURL(/#\/companies$/);
      await expect(
        page.getByText(`Entreprise ${name} supprimée`),
      ).toBeVisible();
      await deleted;
      expect((await people.root.get(`/api/companies/${id}`)).status).toBe(404);
    } finally {
      await page.setViewportSize(widths[0]);
    }
  });
}
