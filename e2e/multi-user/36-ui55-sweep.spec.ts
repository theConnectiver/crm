import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { actors, baseUrl, freshAddress, sessionCookies } from "./support.ts";
import {
  PHONE_MAX_WIDTH,
  UI_WIDTHS,
  smallTargets,
} from "../support/uiProbe.ts";

// UI-55 acceptance sweep (UIR-5): every main screen at 360, 390, 430 and
// 1440 px, light and dark. Each screen loads, does not scroll sideways, has
// targets >= 44 px under 768 px, speaks French with "vous", carries the
// COSMO CRM brand, shows no keyboard-shortcut hint, and raises no console or
// page error. Waits are on state, never on the clock.

test.setTimeout(300_000);
test.use({ actionTimeout: 10_000 });

const root = actors().root;
const SCHEMES = ["light", "dark"] as const;

let contactId = 0;
let dealId = 0;

test.beforeAll(async () => {
  const company = (
    await root.post("/api/companies", { name: "Martin et Fils" })
  ).json<{ id: number }>();
  const contact = (
    await root.post("/api/contacts", {
      first_name: "Camille",
      last_name: "Martin",
      email_jsonb: [{ email: "camille.martin@exemple.fr", type: "Work" }],
      company_id: company.id,
    })
  ).json<{ id: number }>();
  const deal = (
    await root.post("/api/deals", {
      name: "Contrat de maintenance",
      stage: "opportunity",
      amount: 12000,
      index: 0,
      company_id: company.id,
      contact_ids: [contact.id],
    })
  ).json<{ id: number }>();
  contactId = contact.id;
  dealId = deal.id;
});

const SCREENS = (): [string, string][] => [
  ["Accueil", "/#/"],
  ["Contacts", "/#/contacts"],
  ["Fiche contact", `/#/contacts/${contactId}/show`],
  ["Entreprises", "/#/companies"],
  ["Affaires", "/#/deals"],
  ["Fiche affaire", `/#/deals/${dealId}/show`],
  ["Tâches", "/#/tasks"],
  ["Messagerie", "/#/mail"],
  ["Agenda", "/#/calendar"],
  ["Étiquettes", "/#/tags"],
  ["Réglages", "/#/settings"],
  ["Réglages, applications", "/#/settings?tab=connected_apps"],
  ["Réglages, règles", "/#/settings?tab=rules"],
  ["À valider", "/#/approvals"],
  ["Accès IA", "/#/ai-access"],
  ["Profil", "/#/profile"],
  ["Appareils", "/#/devices"],
  ["Administration", "/#/administration"],
  ["Système", "/#/system"],
  ["Page introuvable", "/#/no-such-page"],
];

// Common English words in visible text; fixture mail subjects are data, so the
// mail screen is read without its message list.
const ENGLISH =
  /(?<!\p{L})(the|and|with|your|save|cancel|delete|loading|search|settings|create|edit|add|no results|error|failed|please|sign in|log in|submit)(?!\p{L})/iu;
// Informal French address: the product says "vous".
const TUTOIEMENT = /(?<!\p{L})(tu|toi|ton|tes)(?!\p{L})/iu;
const SHORTCUT = /(⌘|⌥|⇧|\bCtrl\s*\+|\bCmd\s*\+|\bMaj\s*\+|\bAlt\s*\+)/i;

async function openContext(
  browser: Browser,
  size: { width: number; height: number },
  scheme: "light" | "dark",
  signedIn: boolean,
): Promise<BrowserContext> {
  const context = await browser.newContext({
    viewport: size,
    colorScheme: scheme,
    isMobile: size.width <= PHONE_MAX_WIDTH,
    hasTouch: size.width <= PHONE_MAX_WIDTH,
    locale: "fr-FR",
    extraHTTPHeaders: { "x-forwarded-for": freshAddress() },
  });
  if (signedIn) {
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
  }
  return context;
}

async function visibleText(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const lines: string[] = [];
    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
    );
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el || ["SCRIPT", "STYLE"].includes(el.tagName)) continue;
      if (el.closest("[data-sweep-skip]")) continue;
      const t = n.textContent?.trim() ?? "";
      if (t.length > 2 && el.getClientRects().length) lines.push(t);
    }
    return lines;
  });
}

async function checkScreen(
  page: Page,
  label: string,
  path: string,
  width: number,
  scheme: "light" | "dark",
) {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    // A deliberately unknown route answers 404 for its own lookups.
    if (label === "Page introuvable" && /404/.test(m.text())) return;
    problems.push(`console: ${m.text()}`);
  });

  // The request budget is per address: one address per screen keeps a long
  // sweep under the rate limit (429).
  await page.setExtraHTTPHeaders({ "x-forwarded-for": freshAddress() });
  await page.goto(path);
  await expect(page.locator("main, form").first(), `${label}: main visible`)
    .toBeVisible()
    .catch((error: Error) => {
      // Name the address and the errors seen, so a missing shell is diagnosable.
      error.message += `\nurl=${page.url()}\nerrors=${problems.join(" | ")}`;
      throw error;
    });
  await page.waitForLoadState("networkidle");
  await expect(page.locator("html")).toHaveClass(
    scheme === "dark" ? /dark/ : /light/,
  );

  // Loads: no unrecovered error state.
  await expect(
    page.getByRole("alert").filter({ hasText: /Impossible de charger/ }),
  ).toHaveCount(0);

  // No sideways scroll.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect.soft(overflow, `${label}: sideways scroll`).toBeLessThanOrEqual(0);

  // Touch targets on a phone.
  if (width <= PHONE_MAX_WIDTH) {
    const small = (await smallTargets(page)).map(
      (t) => `${t.label} ${t.width}x${t.height}`,
    );
    expect.soft(small, `${label}: targets under 44 px`).toEqual([]);
  }

  // Brand: product name in the tab title, never the upstream name.
  await expect.soft(page).toHaveTitle(/COSMO CRM/);
  const lines =
    label === "Messagerie"
      ? (await visibleText(page)).filter((t) => !/Private to root/.test(t))
      : await visibleText(page);
  const body = lines.join("\n");
  expect.soft(body, `${label}: upstream brand`).not.toMatch(/Atomic CRM/i);

  // French with "vous", no shortcut hint.
  expect
    .soft(
      lines.filter((t) => ENGLISH.test(t)),
      `${label}: English text`,
    )
    .toEqual([]);
  expect
    .soft(
      lines.filter((t) => TUTOIEMENT.test(t)),
      `${label}: tutoiement`,
    )
    .toEqual([]);
  expect
    .soft(
      lines.filter((t) => SHORTCUT.test(t)),
      `${label}: shortcut hint`,
    )
    .toEqual([]);
  await expect.soft(page.locator("kbd")).toHaveCount(0);

  expect.soft(problems, `${label}: console and page errors`).toEqual([]);
}

for (const size of UI_WIDTHS) {
  for (const scheme of SCHEMES) {
    test(`every main screen passes the acceptance sweep at ${size.width} px, ${scheme}`, async ({
      browser,
    }) => {
      const context = await openContext(browser, size, scheme, true);
      for (const [label, path] of SCREENS()) {
        const page = await context.newPage();
        await checkScreen(page, label, path, size.width, scheme);
        await page.close();
      }
      await context.close();
    });

    test(`the login screen passes the acceptance sweep at ${size.width} px, ${scheme}`, async ({
      browser,
    }) => {
      const context = await openContext(browser, size, scheme, false);
      const page = await context.newPage();
      await checkScreen(page, "Connexion", "/#/login", size.width, scheme);
      await expect(
        page.getByRole("heading", { name: "COSMO CRM", level: 1 }),
      ).toBeVisible();
      await context.close();
    });
  }
}
