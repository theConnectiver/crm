import type { Browser, Page } from "@playwright/test";
import type { E2eAccount } from "./fixture/accounts.ts";
import { baseUrl, freshAddress, password, sessionCookies } from "./support.ts";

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

/** A desktop browser context already signed in as `key`: the global setup's session, no login page. */
export async function signedInContext(
  browser: Browser,
  key: E2eAccount["key"],
  viewport = { width: 1440, height: 900 },
) {
  const [name, ...value] = sessionCookies()[key].split("=");
  const context = await browser.newContext({
    viewport,
    locale: "fr-FR",
    extraHTTPHeaders: { "x-forwarded-for": freshAddress() },
  });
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
  return context;
}

/**
 * The "Réglages" footer of the sidebar (devices, Domaines et comptes, ...) is
 * collapsed until the open screen belongs to it (f287528): open it once.
 */
export async function openSettingsGroup(page: Page): Promise<void> {
  const toggle = mainNav(page).getByRole("button", {
    name: "Réglages",
    exact: true,
  });
  await toggle.waitFor();
  if ((await toggle.getAttribute("aria-expanded")) === "false") {
    await toggle.click();
  }
}
