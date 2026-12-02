import { expect, test } from "@playwright/test";
import { ACCOUNTS } from "./fixture/accounts.ts";
import { account, freshAddress, password, refreshSessions } from "./support.ts";
import { mainNav, signInThroughPage } from "./ui.ts";

// Login through the page, as a person does it. One sign-in per user at a time:
// this file replaces the sessions of the three accounts, so it ends by storing
// fresh ones for the specs that follow.

test.afterAll(async () => {
  await refreshSessions();
});

// The image counts attempts per address: give each test its own.
test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": freshAddress() });
});

for (const who of ACCOUNTS) {
  test(`${who.key} signs in on the login page and stays signed in after a reload`, async ({
    page,
  }) => {
    await signInThroughPage(page, who, password);

    // The app is shown: the login form is gone and the main navigation is there.
    await expect(
      mainNav(page).getByRole("link", { name: "Courrier", exact: true }),
    ).toBeVisible();
    await expect(page.getByLabel("Adresse e-mail")).toBeHidden();

    await page.reload();
    await expect(
      mainNav(page).getByRole("link", { name: "Courrier", exact: true }),
    ).toBeVisible();

    const session = await page.request.get("/auth/session");
    expect(await session.json()).toEqual({ email: who.email });
  });
}

test("a wrong password is refused and the login page stays", async ({
  page,
}) => {
  await signInThroughPage(page, account("a"), "not-the-password");
  await expect(page.getByRole("alert")).toHaveText(
    "E-mail, mot de passe ou code incorrect.",
  );
  await expect(page.getByLabel("Adresse e-mail")).toBeVisible();
  const session = await page.request.get("/auth/session");
  expect(session.status()).toBe(401);
});

test("an address that is not an account is refused the same way", async ({
  page,
}) => {
  await signInThroughPage(
    page,
    { ...account("a"), email: "nobody@example.test" },
    password,
  );
  await expect(page.getByRole("alert")).toHaveText(
    "E-mail, mot de passe ou code incorrect.",
  );
});

// Bug found by this suite, not fixed here (U8 changes no product code): opening
// the address `/` without a session leaves a blank page. The front asks the
// server to sign out, which answers 401 to a caller with no session, and that
// error stops the redirect to the login page. The login page itself works at
// `/#/login`, which is what the tests above use.
test.fixme("opening the app without a session shows the login page", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByLabel("Adresse e-mail")).toBeVisible();
});
