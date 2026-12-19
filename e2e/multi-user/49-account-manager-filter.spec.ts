import { expect, test } from "@playwright/test";
import { account, actors, unique } from "./support.ts";
import { signedInContext } from "./ui.ts";

// Ported from e2e/adminAccountManagerFilter.spec.ts. The filter lists every
// user by e-mail (everyone sees everything by default, so a non-admin gets the
// same list); the old "no list for a non-admin" case now asserts the filter
// still narrows to the user's own records.

test.describe.configure({ mode: "serial" });

const people = actors();
const tag = unique("Filtre responsable");
const adaLast = `${tag} Lovelace`;
const graceLast = `${tag} Hopper`;

test.beforeAll(async () => {
  const company = await people.root.post("/api/companies", {
    name: `${tag} Smith Corp`,
  });
  expect(company.status).toBe(201);
  const companyId = company.json<{ id: number }>().id;
  // A record belongs to its creator: Ada to root (admin), Grace to a (teammate).
  for (const [who, first, last, title] of [
    [people.root, "Ada", adaLast, "CTO"],
    [people.a, "Grace", graceLast, "Rear Admiral"],
  ] as const) {
    const made = await who.post("/api/contacts", {
      first_name: first,
      last_name: last,
      title,
      company_id: companyId,
      email_jsonb: [],
    });
    expect(made.status).toBe(201);
  }
});

test("admin narrows the contact list down to a teammate's contacts", async ({
  browser,
}) => {
  const context = await signedInContext(browser, "root");
  const page = await context.newPage();
  await page.goto("/#/contacts");
  await page
    .getByRole("searchbox", { name: "Rechercher un contact" })
    .fill(tag);
  await expect(page.getByText(`Ada ${adaLast}`)).toBeVisible();
  await expect(page.getByText(`Grace ${graceLast}`)).toBeVisible();

  const teammate = page.getByRole("button", { name: account("a").email });
  await teammate.click();
  await expect(page.getByText(`Grace ${graceLast}`)).toBeVisible();
  await expect(page.getByText(`Ada ${adaLast}`)).toBeHidden();

  await teammate.click();
  await expect(page.getByText(`Ada ${adaLast}`)).toBeVisible();
  await expect(page.getByText(`Grace ${graceLast}`)).toBeVisible();
  await context.close();
});

test("a non-admin user filters on their own records with Moi", async ({
  browser,
}) => {
  const context = await signedInContext(browser, "a");
  const page = await context.newPage();
  await page.goto("/#/contacts");
  await page
    .getByRole("searchbox", { name: "Rechercher un contact" })
    .fill(tag);
  await expect(page.getByText(`Grace ${graceLast}`)).toBeVisible();

  const me = page.getByRole("button", { name: "Moi", exact: true });
  await expect(me).toBeVisible();
  await me.click();
  await expect(page.getByText(`Grace ${graceLast}`)).toBeVisible();
  await expect(page.getByText(`Ada ${adaLast}`)).toBeHidden();
  await context.close();
});

// OWN-1: a member whose role reads users over their own row only gets no
// account manager list (the server hides the other users).
test("a non-admin user gets no account manager list", async ({ browser }) => {
  const members = (await people.root.get("/api/admin/members")).json<
    { id: number; email: string }[]
  >();
  const memberA = members.find((m) => m.email === account("a").email)!;
  const created = await people.root.post("/api/admin/roles", {
    name: `Own users ${Date.now()}`,
    permissions: { "*": { read: "all" }, users: { read: "own" } },
  });
  expect(created.status).toBe(201);
  const role = created.json<{ id: number }>();
  // Back to the role the global setup gave the account: a null role would be the
  // least-privilege default Member (0060), which every later spec would inherit.
  const standard = (await people.root.get("/api/admin/roles"))
    .json<{ id: number; name: string }[]>()
    .find((r) => r.name === "Standard")!;
  const assign = (roleId: number | null) =>
    people.root.call("PUT", `/api/admin/members/${memberA.id}`, {
      json: { role_id: roleId, team_id: null },
    });
  try {
    expect((await assign(role.id)).status).toBe(200);
    const context = await signedInContext(browser, "a");
    const page = await context.newPage();
    await page.goto("/#/contacts");
    await page
      .getByRole("searchbox", { name: "Rechercher un contact" })
      .fill(tag);
    await expect(page.getByText(`Grace ${graceLast}`)).toBeVisible();

    await expect(
      page.getByRole("button", { name: "Moi", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: account("root").email }),
    ).toBeHidden();
    await context.close();
  } finally {
    await assign(standard.id);
    await people.root.delete(`/api/admin/roles/${role.id}`);
  }
});
