import { expect, test, type Page } from "@playwright/test";
import {
  actors,
  baseUrl,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";

// MCP-7 / SAFE-2: the Accès IA screen shows the address an AI connects to, and
// an action an AI client asks for with a Bearer key (a DELETE) waits in
// "À valider" until a person approves it: only then is the record deleted.

test.describe.configure({ mode: "serial" });

let page: Page;
const root = actors().root;

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    locale: "fr-FR",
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

test("the page shows the MCP address and says the AI connects with OAuth", async () => {
  await page.goto("/#/ai-access");

  await expect(page.getByTestId("address-mcp")).toHaveText(/\/mcp$/);
  await expect(page.getByTestId("address-api")).toHaveText(/\/api$/);
  await expect(page.getByText(/se connecte avec OAuth/)).toBeVisible();
  await expect(
    page.getByRole("tab", { name: "Applications connectées" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test("an approval created by a Bearer DELETE appears in À valider and approving it deletes the record", async () => {
  const key = await root.post("/api/admin/ai-access/keys", {
    name: unique("Clé validation"),
    scope: "write",
  });
  expect(key.status).toBe(201);
  const keyId = key.json<{ id: number }>().id;
  const bearer = {
    authorization: `Bearer ${key.json<{ token: string }>().token}`,
  };
  const created = await root.post("/api/companies", {
    name: unique("Société à supprimer"),
  });
  expect(created.status).toBe(201);
  const { id } = created.json<{ id: number }>();

  const held = await root.delete(`/api/companies/${id}`, {
    headers: bearer,
    anonymous: true,
  });
  expect(held.status).toBe(202);
  expect((await root.get(`/api/companies/${id}`)).status).toBe(200);

  await page.goto("/#/approvals");
  const row = page.getByTestId("approval-row").filter({ hasText: `n° ${id}` });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Voir le détail" }).click();
  await expect(row.getByTestId("approval-preview")).toContainText(
    `DELETE /api/companies/${id}`,
  );

  await row.getByRole("button", { name: "Valider" }).click();
  await expect(page.getByText("Action exécutée.")).toBeVisible();
  await expect(row).toHaveCount(0);
  await expect
    .poll(async () => (await root.get(`/api/companies/${id}`)).status)
    .toBe(404);

  // Leave no active key behind: other specs expect an empty key list.
  expect((await root.delete(`/api/admin/ai-access/keys/${keyId}`)).status).toBe(
    204,
  );
});
