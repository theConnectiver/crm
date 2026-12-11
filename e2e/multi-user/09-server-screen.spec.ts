import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
  type Response,
} from "@playwright/test";
import {
  actors,
  baseUrl,
  adminCalls,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";
import { mainNav } from "./ui.ts";

// The Serveur screen (UX-Server): every tab shows the data of the fixture, a
// user is refused (403) and has no menu entry, accounts can still be created,
// disabled and deleted from it, and the screen loads without a console error,
// page error, CSP violation or failed request (UA 4). The page reuses the
// sessions stored by the global setup (the image limits logins per account).

const people = actors();
const stalwartCalls = adminCalls;

const newRoutes: { method: string; path: string; json?: unknown }[] = [
  { method: "GET", path: "/api/admin/domains/b/dns" },
  { method: "GET", path: "/api/admin/domains/b/dns/check" },
  { method: "GET", path: "/api/admin/todo" },
  { method: "GET", path: "/api/admin/accounts/acc-a/aliases" },
  { method: "GET", path: "/api/admin/groups" },
  { method: "GET", path: "/api/admin/lists" },
  { method: "GET", path: "/api/admin/queue" },
  { method: "POST", path: "/api/admin/queue/q1/retry" },
  { method: "DELETE", path: "/api/admin/queue/q1" },
];

const open = async (
  browser: Browser,
  who: "root" | "a",
  size = { width: 1440, height: 900 },
): Promise<{ context: BrowserContext; page: Page }> => {
  const context = await browser.newContext({
    viewport: size,
    extraHTTPHeaders: { "x-forwarded-for": freshAddress() },
  });
  const [name, ...value] = sessionCookies()[who].split("=");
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
  return { context, page: await context.newPage() };
};

test("positive control: a super-admin admin call is counted by the fixture", async () => {
  const before = await stalwartCalls();
  const answer = await people.root.get("/api/admin/domains");
  expect(answer.status).toBe(200);
  expect(await stalwartCalls()).toBeGreaterThan(before);
});

test("a user gets 403 on the server routes, and no menu entry", async ({
  browser,
}) => {
  const before = await stalwartCalls();
  for (const route of newRoutes) {
    const answer = await people.a.call(route.method, route.path, {
      json: route.json,
    });
    expect(answer.status, `${route.method} ${route.path}`).toBe(403);
  }
  expect(await stalwartCalls()).toBe(before);

  const { context, page } = await open(browser, "a");
  await page.goto("/#/mail");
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
  await context.close();
});

test("every tab shows the fixture data, with no console error, page error, CSP violation or failed request", async ({
  browser,
}) => {
  const { context, page } = await open(browser, "root");
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const failed: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text());
  });
  page.on("pageerror", (e) => pageErrors.push(e.message));
  page.on("response", (r: Response) => {
    if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`);
  });
  await page.addInitScript(() => {
    (window as unknown as { __csp: string[] }).__csp = [];
    document.addEventListener("securitypolicyviolation", (e) =>
      (window as unknown as { __csp: string[] }).__csp.push(
        `${e.violatedDirective} ${e.blockedURI}`,
      ),
    );
  });

  await page.goto("/#/administration");
  await expect(
    page.getByRole("heading", { name: "Domaines et comptes", level: 1 }),
  ).toBeVisible();
  const top = page.getByRole("tablist", { name: "Sections du serveur" });

  // Vue d'ensemble: counts, services, "À traiter" (the domain has no DKIM key).
  await expect(page.getByText("Messages en file")).toBeVisible();
  await expect(page.getByText("SMTP entrant")).toBeVisible();
  await expect(page.getByText("cosmohpi.com : aucune clé DKIM")).toBeVisible();

  // Domaines: one tab per kind of record, values from the zone of the fixture.
  await top.getByRole("tab", { name: "Domaines" }).click();
  await expect(
    page.getByRole("heading", { name: "cosmohpi.com", level: 2 }),
  ).toBeVisible();
  const kinds: [string, string][] = [
    ["MX", "10 mail.cosmohpi.com."],
    ["SPF", "v=spf1 mx -all"],
    ["DMARC", "v=DMARC1; p=quarantine"],
    ["MTA-STS", "v=STSv1"],
    ["TLS-RPT", "v=TLSRPTv1"],
  ];
  for (const [tab, value] of kinds) {
    await page.getByRole("tab", { name: tab, exact: true }).click();
    await expect(page.getByText(value).first()).toBeVisible();
  }
  await page.getByRole("tab", { name: "DKIM", exact: true }).click();
  await expect(page.getByText("Aucune clé DKIM.")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Vérifier le DNS" }),
  ).toBeVisible();

  await top.getByRole("tab", { name: "Comptes" }).click();
  await expect(
    page
      .getByRole("tabpanel", { name: "Comptes" })
      .getByText("root@example.test"),
  ).toBeVisible();

  await top.getByRole("tab", { name: "Alias et listes" }).click();
  await expect(page.getByText("postmaster@cosmohpi.com")).toBeVisible();
  await expect(page.getByText("equipe@cosmohpi.com")).toBeVisible();
  await expect(page.getByText("annonces@cosmohpi.com")).toBeVisible();
  await expect(page.getByText("bob@example.org")).toBeVisible();

  await top.getByRole("tab", { name: "File d'attente" }).click();
  await expect(page.getByText("q1", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Avancer la prochaine tentative du message de alice@cosmohpi.com",
    }),
  ).toBeVisible();

  const csp = await page.evaluate(
    () => (window as unknown as { __csp: string[] }).__csp,
  );
  expect({ consoleErrors, pageErrors, csp, failed }).toEqual({
    consoleErrors: [],
    pageErrors: [],
    csp: [],
    failed: [],
  });
  await context.close();
});

test("an account is created, disabled and deleted from the Comptes tab", async ({
  browser,
}) => {
  const { context, page } = await open(browser, "root");
  const name = unique("ux")
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase();
  const email = `${name}@cosmohpi.com`;

  await page.goto("/#/administration?tab=accounts");
  await page.getByRole("button", { name: "Créer le compte" }).click();
  await page.getByLabel("Identifiant (avant le @)").fill(name);
  await page.getByRole("combobox", { name: "Domaine" }).click();
  await page.getByRole("option", { name: "cosmohpi.com", exact: true }).click();
  await page
    .getByLabel("Mot de passe initial")
    .fill("A-long-throwaway-password-1");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText(email, { exact: true })).toBeVisible();

  await page.getByRole("button", { name: `Désactiver ${email}` }).click();
  await expect(
    page.getByRole("button", { name: `Activer ${email}` }),
  ).toBeVisible();

  await page.getByRole("button", { name: `Supprimer ${email}` }).click();
  await expect(page.getByText(email, { exact: true })).toHaveCount(0);
  // The DELETE is held back behind "Annuler": leaving the page sends it.
  await page.goto("/#/mail");
  await expect
    .poll(async () => {
      const answer = await people.root.get("/api/admin/accounts");
      return answer.text.includes(email);
    })
    .toBe(false);
  await context.close();
});

test("at 390 px the tabs are whole, the rows are stacked with their buttons and the page does not scroll sideways", async ({
  browser,
}) => {
  const { context, page } = await open(browser, "root", {
    width: 390,
    height: 844,
  });
  const noSidewaysScroll = async () =>
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      ),
    ).toBeLessThanOrEqual(0);
  // Every list the tab shows is a 44 px touch target (the list itself, not its frame).
  const smallLists = () =>
    page.evaluate(() =>
      [...document.querySelectorAll("select")]
        .filter((el) => el.offsetHeight > 0 && el.offsetHeight < 44)
        .map(
          (el) =>
            `${el.getAttribute("aria-label") ?? el.id} ${el.offsetHeight}px`,
        ),
    );
  await page.goto("/#/administration");
  const top = page.getByRole("tablist", { name: "Sections du serveur" });
  await top.getByRole("tab", { name: "Comptes" }).click();
  await expect(
    page.getByRole("button", { name: "Créer le compte" }),
  ).toBeVisible();
  await expect(page.locator("select")).toHaveCount(0);
  expect(await smallLists()).toEqual([]);
  for (const name of [
    "Vue d'ensemble",
    "Domaines",
    "Comptes",
    "Alias et listes",
    "File d'attente",
  ]) {
    const tab = top.getByRole("tab", { name });
    await expect(tab).toBeVisible();
    // Whole label: the tab ends inside the window.
    const box = (await tab.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
  }
  await noSidewaysScroll();

  await top.getByRole("tab", { name: "Alias et listes" }).click();
  await expect(
    page.getByRole("button", {
      name: "Désactiver l'alias postmaster@cosmohpi.com",
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Supprimer l'alias postmaster@cosmohpi.com",
    }),
  ).toBeVisible();
  await noSidewaysScroll();
  expect(await smallLists()).toEqual([]);

  await top.getByRole("tab", { name: "File d'attente" }).click();
  await expect(
    page.getByRole("button", {
      name: "Avancer la prochaine tentative du message de alice@cosmohpi.com",
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Supprimer le message de alice@cosmohpi.com",
    }),
  ).toBeVisible();
  await noSidewaysScroll();
  await expect(page.locator("select").first()).toBeVisible();
  expect(await smallLists()).toEqual([]);
  await context.close();
});
