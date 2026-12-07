import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { anonymous, baseUrl, freshAddress, sessionCookies } from "./support.ts";

// The Accès IA screen (UX-AIAccess), through the page signed in as the
// super-admin: a key's secret is shown once, its actions reach the log, and a
// revoked key leaves the list. The page reuses the session the global setup
// stored for root (the image limits logins per account).

test.describe.configure({ mode: "serial" });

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

test("the page never shows a broken API address, and loads clean", async () => {
  const problems: string[] = [];
  page.on(
    "console",
    (m) => m.type() === "error" && problems.push(`console: ${m.text()}`),
  );
  page.on(
    "response",
    (r) => r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`),
  );
  await page.addInitScript(() =>
    document.addEventListener("securitypolicyviolation", (e) =>
      console.error(`csp: ${e.violatedDirective} ${e.blockedURI}`),
    ),
  );
  await page.goto("/#/ai-access");
  await expect(
    page.getByRole("heading", { name: "Accès IA", level: 1 }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Clés API (ancien mode)" }).click();
  await expect(page.getByText("Aucune clé.")).toBeVisible();
  const text = (await page.locator("body").textContent()) ?? "";
  expect(text).not.toContain("undefined");
  expect(text).not.toContain("functions/v1/mcp");
  await page.waitForLoadState("networkidle");
  expect(problems).toEqual([]);
});

test("the secret is shown once, the key's actions reach the log, then it is revoked", async () => {
  await page.goto("/#/ai-access");
  await page.getByRole("tab", { name: "Clés API (ancien mode)" }).click();
  await page.getByRole("button", { name: "Nouvelle clé" }).click();
  await page.getByLabel("Nom", { exact: true }).fill("Clé de test");
  await page.getByRole("radio", { name: "Lecture et écriture" }).click();
  await page.getByRole("button", { name: "Créer la clé" }).click();

  const secret = page.getByTestId("key-secret");
  await expect(secret).toBeVisible();
  const token = (await secret.textContent())!;
  expect(token.length).toBeGreaterThan(8);

  // A write made with the key is recorded under its name.
  const write = await anonymous.post(
    "/api/companies",
    { name: "Société de la clé" },
    { headers: { authorization: `Bearer ${token}` } },
  );
  expect(write.status).toBe(201);

  await page.reload();
  await page.getByRole("tab", { name: "Clés API (ancien mode)" }).click();
  await expect(page.getByTestId("key-secret")).toHaveCount(0);
  await expect(page.getByText("Clé de test")).toBeVisible();

  await page.getByRole("tab", { name: "Journal" }).click();
  await page.getByRole("radio", { name: "Clé de test" }).click();
  await expect(page.getByText("Création", { exact: true })).toHaveCount(2);
  await expect(page.getByText(/^companies #\d+$/)).toBeVisible();

  await page.getByRole("tab", { name: "Clés" }).click();
  await page.getByRole("button", { name: "Révoquer Clé de test" }).click();
  await expect(page.getByText("Aucune clé.")).toBeVisible();
  await expect(page.getByText("Clé de test")).toHaveCount(0);
});
