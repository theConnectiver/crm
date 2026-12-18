import { expect, test } from "@playwright/test";
import { account, actors, freshAddress } from "./support.ts";
import { mainNav, openSettingsGroup, signInThroughPage } from "./ui.ts";

// Teams and roles (CRM-7): the super-admin sets what a member may do; the
// server enforces it on every route, for the session and for tokens alike.

const people = actors();

test("a member's role limits what they read, and a plain user cannot administer roles", async () => {
  const members = (await people.root.get("/api/admin/members")).json<
    { id: number; email: string }[]
  >();
  const standard = (await people.root.get("/api/admin/roles"))
    .json<{ id: number; name: string }[]>()
    .find((r) => r.name === "Standard")!;
  const memberA = members.find((m) => m.email === account("a").email)!;
  const created = await people.root.post("/api/admin/roles", {
    name: `Sans tâches ${Date.now()}`,
    permissions: { contacts: { read: "all" } },
  });
  expect(created.status).toBe(201);
  const role = created.json<{ id: number }>();
  try {
    expect(
      (
        await people.root.call("PUT", `/api/admin/members/${memberA.id}`, {
          json: {
            role_id: role.id,
            team_id: null,
          },
        })
      ).status,
    ).toBe(200);
    expect((await people.a.get("/api/tasks")).status).toBe(403);
    expect((await people.a.get("/api/contacts")).status).toBe(200);
    expect((await people.a.get("/api/admin/roles")).status).toBe(403);
  } finally {
    await people.root.call("PUT", `/api/admin/members/${memberA.id}`, {
      json: {
        role_id: standard.id,
        team_id: null,
      },
    });
    await people.root.delete(`/api/admin/roles/${role.id}`);
  }
  expect((await people.a.get("/api/tasks")).status).toBe(200);
});

test("the super-admin opens the Rôles tab of Administration", async ({
  page,
  context,
}) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": freshAddress() });
  await signInThroughPage(page, account("root"));
  // Sign-in ends on the start page: open Administration through the menu so
  // the post-login redirect cannot overwrite the address.
  await openSettingsGroup(page);
  await mainNav(page)
    .getByRole("link", { name: "Domaines et comptes", exact: true })
    .click();
  await page.getByRole("tab", { name: "Rôles", exact: true }).click();
  await expect(page).toHaveURL(/#\/administration\?tab=roles$/);
  await expect(
    page.getByRole("heading", { name: "Équipes", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("region", { name: "Standard" })).toBeVisible();
});
