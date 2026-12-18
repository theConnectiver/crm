import { expect, test } from "@playwright/test";
import { account, actors, adminCalls, freshAddress } from "./support.ts";
import { mainNav, signInThroughPage } from "./ui.ts";

// Administration is the super-admin's alone: the page is hidden from the users
// and every /api/admin route answers 403 before Stalwart is asked.

const people = actors();
const stalwartCalls = adminCalls;

const adminRoutes: { method: string; path: string; json?: unknown }[] = [
  { method: "GET", path: "/api/admin/domains" },
  { method: "GET", path: "/api/admin/domains/b" },
  { method: "POST", path: "/api/admin/domains", json: { name: "evil.test" } },
  { method: "PATCH", path: "/api/admin/domains/b", json: { description: "x" } },
  { method: "DELETE", path: "/api/admin/domains/b" },
  { method: "GET", path: "/api/admin/domains/b/dkim" },
  { method: "POST", path: "/api/admin/domains/b/dkim", json: {} },
  { method: "GET", path: "/api/admin/accounts" },
  { method: "GET", path: "/api/admin/accounts/acc-a" },
  {
    method: "POST",
    path: "/api/admin/accounts",
    json: { name: "x", domainId: "b", password: "A-long-throwaway-password-1" },
  },
  { method: "POST", path: "/api/admin/accounts/adopt", json: {} },
  {
    method: "PATCH",
    path: "/api/admin/accounts/acc-a",
    json: { disabled: true },
  },
  {
    method: "POST",
    path: "/api/admin/accounts/acc-b/password",
    json: { password: "A-long-throwaway-password-1" },
  },
  { method: "DELETE", path: "/api/admin/accounts/acc-b" },
];

test("every administration route answers 403 to a user, and Stalwart is not asked", async () => {
  const before = await stalwartCalls();
  for (const who of [people.a, people.b]) {
    for (const route of adminRoutes) {
      const answer = await who.call(route.method, route.path, {
        json: route.json,
      });
      expect(answer.status, `${route.method} ${route.path}`).toBe(403);
    }
  }
  expect(await stalwartCalls()).toBe(before);
});

test("positive control: a super-admin admin call is counted by the fixture", async () => {
  const before = await stalwartCalls();
  const answer = await people.root.get("/api/admin/domains");
  expect(answer.status).toBe(200);
  expect(await stalwartCalls()).toBeGreaterThan(before);
});

test("the super-admin lists the three accounts, adopted, with their roles", async () => {
  const accounts = (await people.root.get("/api/admin/accounts")).json<
    { email: string; adopted: boolean; role: string | null }[]
  >();
  for (const key of ["root", "a", "b"] as const) {
    const found = accounts.find((x) => x.email === account(key).email);
    expect(found, key).toBeDefined();
    expect(found!.adopted).toBe(true);
    expect(found!.role).toBe(account(key).role);
  }
  expect((await people.root.get("/api/admin/domains")).status).toBe(200);
});

test("an API token cannot reach Administration or the session routes", async () => {
  const created = await people.root.post("/auth/tokens", {
    name: "e2e token",
    scope: "write",
  });
  expect(created.status).toBe(201);
  const { token, id } = created.json<{ token: string; id: number }>();
  try {
    const bearer = { authorization: `Bearer ${token}` };
    for (const path of [
      "/auth/session",
      "/auth/tokens",
      "/api/admin/accounts",
      "/api/admin/domains",
    ]) {
      const answer = await people.root.get(path, {
        headers: bearer,
        anonymous: true,
      });
      expect(answer.status, path).toBe(401);
    }
    const spec = await people.root.get("/openapi.json", {
      headers: bearer,
      anonymous: true,
    });
    expect(spec.status).toBe(200);
  } finally {
    await people.root.delete(`/auth/tokens/${id}`);
  }
});

test("the super-admin sees the Administration entry and page", async ({
  page,
  context,
}) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": freshAddress() });
  await signInThroughPage(page, account("root"));
  // The settings group of the menu is collapsed until its screen is open
  // (f287528): open it to reach the entry.
  await page
    .getByRole("navigation", { name: "Navigation principale" })
    .getByRole("button", { name: "Réglages", exact: true })
    .click();
  const entry = page.getByRole("link", {
    name: "Domaines et comptes",
    exact: true,
  });
  await expect(entry).toBeVisible();
  await entry.click();
  await expect(
    page.getByRole("heading", { name: "Domaines et comptes", level: 1 }),
  ).toBeVisible();
});

test("a user has no Administration entry and is sent back from its address", async ({
  page,
  context,
}) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": freshAddress() });
  await signInThroughPage(page, account("a"));
  await expect(
    mainNav(page).getByRole("link", { name: "Messagerie", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Domaines et comptes", exact: true }),
  ).toHaveCount(0);

  await page.goto("/#/administration");
  await expect(
    page.getByText("Accès réservé à l'administrateur", { exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL(/#\/administration$/);
  await expect(
    page.getByRole("heading", { name: "Domaines et comptes", level: 1 }),
  ).toHaveCount(0);
});
