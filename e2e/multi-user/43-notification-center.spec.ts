import { expect, test, type Page } from "@playwright/test";
import {
  actors,
  baseUrl,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";

// CAL-5: a held approval lands in the caller's notification center, unread,
// reachable from the bell; marking it read clears the badge, and another user
// never sees it.

test.describe.configure({ mode: "serial" });

let page: Page;
const { root, a } = actors();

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

test("a held approval appears unread in the center, opens its target and can be marked read", async () => {
  const key = await root.post("/api/admin/ai-access/keys", {
    name: unique("Clé notifications"),
    scope: "write",
  });
  expect(key.status).toBe(201);
  const keyId = key.json<{ id: number }>().id;
  const bearer = {
    authorization: `Bearer ${key.json<{ token: string }>().token}`,
  };
  const created = await root.post("/api/companies", {
    name: unique("Société notifiée"),
  });
  const { id } = created.json<{ id: number }>();
  const held = await root.delete(`/api/companies/${id}`, {
    headers: bearer,
    anonymous: true,
  });
  expect(held.status).toBe(202);

  await page.goto("/#/notifications");
  const row = page
    .getByTestId("notification-row")
    .filter({ hasText: "Validation requise" })
    .first();
  await expect(row).toBeVisible();
  await expect(row).toHaveAttribute("data-unread", "true");
  await expect(page.getByTestId("notification-badge")).toBeVisible();

  await row.getByRole("button", { name: "Marquer comme lue" }).click();
  await expect(row).toHaveAttribute("data-unread", "false");

  await row.getByText("Validation requise").click();
  await expect(page).toHaveURL(/#\/approvals/);

  expect((await root.delete(`/api/admin/ai-access/keys/${keyId}`)).status).toBe(
    204,
  );
});

test("another user never sees these notifications", async () => {
  const mine = (await root.get("/api/notifications")).json<{
    items: unknown[];
  }>();
  expect(mine.items.length).toBeGreaterThan(0);
  const theirs = (await a.get("/api/notifications")).json<{
    items: { title: string }[];
  }>();
  expect(theirs.items.some((i) => i.title === "Validation requise")).toBe(
    false,
  );
});
