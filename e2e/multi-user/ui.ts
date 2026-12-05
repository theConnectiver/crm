import type { Page } from "@playwright/test";
import type { E2eAccount } from "./fixture/accounts.ts";
import { password } from "./support.ts";

/** The login page, reached by its address (see the fixme in 01-login.spec.ts for `/`). */
export const LOGIN_URL = "/#/login";

/** Sign a person in on the login page: e-mail, password, "Se connecter". */
export async function signInThroughPage(
  page: Page,
  who: E2eAccount,
  secret = password,
): Promise<void> {
  await page.goto(LOGIN_URL);
  await page.getByLabel("Adresse e-mail").fill(who.email);
  await page.getByLabel("Mot de passe", { exact: true }).fill(secret);
  await page.getByRole("button", { name: "Se connecter" }).click();
}

/**
 * The main navigation. Several screens repeat a link name elsewhere (the start
 * page shortcuts also say "Messagerie"), so a navigation entry is looked up here.
 */
export const mainNav = (page: Page) =>
  page.getByRole("navigation", { name: "Navigation principale" });
