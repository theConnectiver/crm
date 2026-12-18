import { expect, test } from "@playwright/test";
import { ACCOUNTS } from "./fixture/accounts.ts";
import { account, freshAddress, password } from "./support.ts";
import { mainNav, signInThroughPage } from "./ui.ts";

// Login through the page, as a person does it. Each sign-in opens its own
// session (a user keeps up to ten), so the sessions the other files hold stay
// valid; the image allows ten sign-ins per account in 15 minutes, which the
// whole suite shares.

// The image counts attempts per address: give each test its own.
test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": freshAddress() });
});

// Account c is reserved for the access-denied spec and its own sign-in budget.
for (const who of ACCOUNTS.filter((entry) => entry.key !== "c")) {
  test(`${who.key} signs in on the login page and stays signed in after a reload`, async ({
    page,
  }) => {
    await signInThroughPage(page, who, password);

    // The app is shown: the login form is gone and the main navigation is there.
    await expect(
      mainNav(page).getByRole("link", { name: "Messagerie", exact: true }),
    ).toBeVisible();
    await expect(page.getByLabel("Adresse e-mail")).toBeHidden();

    await page.reload();
    await expect(
      mainNav(page).getByRole("link", { name: "Messagerie", exact: true }),
    ).toBeVisible();

    const session = await page.request.get("/auth/session");
    expect(await session.json()).toMatchObject({ email: who.email });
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
