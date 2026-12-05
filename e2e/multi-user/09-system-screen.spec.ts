import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import {
  actors,
  baseUrl,
  freshAddress,
  sessionCookies,
  type ActorKey,
} from "./support.ts";

// The Antispam et système screen (UX-System), through the page. Every block
// reads and writes through its server function (served here by the Stalwart
// fixture) and the user gets neither the page nor the routes. Like the devices
// screen, the pages reuse the sessions the global setup stored.

test.describe.configure({ mode: "serial" });

const people = actors();
const contexts: BrowserContext[] = [];

// What a page reports about itself: console errors, uncaught errors, answers
// of 400 and above, CSP violations. Every tab must load with none.
const problems = new WeakMap<Page, string[]>();

const watch = async (page: Page) => {
  const list: string[] = [];
  problems.set(page, list);
  page.on("console", (m) => {
    if (m.type() === "error") list.push(`console: ${m.text()}`);
  });
  page.on("pageerror", (e) => list.push(`pageerror: ${e.message}`));
  page.on("response", (r) => {
    if (r.status() >= 400) list.push(`${r.status()} ${r.url()}`);
  });
  await page.addInitScript(() => {
    (window as unknown as { __csp: string[] }).__csp = [];
    document.addEventListener("securitypolicyviolation", (e) =>
      (window as unknown as { __csp: string[] }).__csp.push(
        `${e.violatedDirective} ${e.blockedURI}`,
      ),
    );
  });
};

const expectClean = async (page: Page) => {
  const csp = await page.evaluate(
    () => (window as unknown as { __csp: string[] }).__csp,
  );
  expect([
    ...(problems.get(page) ?? []),
    ...csp.map((c) => `csp: ${c}`),
  ]).toEqual([]);
};

const pageAs = async (
  browser: Browser,
  who: ActorKey,
  size = { width: 1440, height: 900 },
): Promise<Page> => {
  const context = await browser.newContext({
    viewport: size,
    extraHTTPHeaders: { "x-forwarded-for": freshAddress() },
  });
  contexts.push(context);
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
  const page = await context.newPage();
  await watch(page);
  return page;
};

test.afterAll(async () => {
  await Promise.all(contexts.map((c) => c.close()));
});

test("a user gets no page, no menu entry and a 403 on the routes", async ({
  browser,
}) => {
  for (const path of [
    "/api/admin/spam/settings",
    "/api/admin/spam/learning",
    "/api/admin/spam/ips/allow",
    "/api/admin/reports/dmarc/received",
    "/api/admin/logs",
    "/api/admin/certificates",
  ]) {
    expect((await people.a.get(path)).status, path).toBe(403);
  }
  const page = await pageAs(browser, "a");
  await page.goto("/#/system");
  await expect(
    page.getByText("Accès réservé à l'administrateur", { exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL(/#\/system$/);
  await expect(
    page.getByRole("link", { name: "Antispam et système" }),
  ).toHaveCount(0);
});

test("reports: the DMARC and TLS-RPT reports of the fixture are listed with their rows", async ({
  browser,
}) => {
  const page = await pageAs(browser, "root");
  await page.goto("/#/system");
  await expect(
    page.getByRole("heading", { name: "Antispam et système", level: 1 }),
  ).toBeVisible();
  await expect(page.getByText("Reporter Inc").first()).toBeVisible();
  await expect(page.getByText("198.51.100.9")).toBeVisible();

  await page.getByRole("tab", { name: "TLS-RPT" }).click();
  await expect(page.getByText("TLS Reporter").first()).toBeVisible();

  // Backups are not served by the server: no tab, no control.
  await expect(page.getByRole("tab", { name: /sauvegarde/i })).toHaveCount(0);
  await expectClean(page);
});

test("thresholds: a saved score survives a reload", async ({ browser }) => {
  const page = await pageAs(browser, "root");
  await page.goto("/#/system?tab=antispam");
  const field = page.getByLabel(/Classer en pourriel/);
  await expect(field).toBeVisible();
  const before = Number(await field.inputValue());
  const next = before === 6.5 ? 7 : 6.5;
  await field.fill(String(next));
  await page.getByRole("button", { name: "Enregistrer" }).first().click();
  await expect(page.getByText("Enregistré.").first()).toBeVisible();

  await page.reload();
  await expect(page.getByLabel(/Classer en pourriel/)).toHaveValue(
    String(next),
  );
  const stored = (await people.root.get("/api/admin/spam/settings")).json<{
    scoreSpam: number;
  }>();
  expect(stored.scoreSpam).toBe(next);
  await expectClean(page);
});

test("allow and block lists: an IP and a sender are added then removed", async ({
  browser,
}) => {
  const page = await pageAs(browser, "root");
  await page.goto("/#/system?tab=antispam");
  const allow = page.getByLabel("Adresse, domaine ou IP à autoriser");
  await expect(allow).toBeVisible();

  await allow.fill("198.51.100.77");
  await page.getByRole("button", { name: "Ajouter" }).first().click();
  await expect(page.getByText("198.51.100.77")).toBeVisible();
  await allow.fill("ami.example");
  await page.getByRole("button", { name: "Ajouter" }).first().click();
  await expect(page.getByText("@ami.example")).toBeVisible();

  const block = page.getByLabel("Adresse, domaine ou IP à bloquer");
  await block.fill("203.0.113.99");
  await page.getByRole("button", { name: "Ajouter" }).last().click();
  await expect(page.getByText("203.0.113.99")).toBeVisible();

  const ips = (await people.root.get("/api/admin/spam/ips/allow")).json<
    { address: string }[]
  >();
  expect(ips.map((i) => i.address)).toContain("198.51.100.77");

  await page.reload();
  await expect(page.getByText("@ami.example")).toBeVisible();
  for (const entry of ["198.51.100.77", "@ami.example", "203.0.113.99"]) {
    await page.getByRole("button", { name: `Retirer ${entry}` }).click();
    await expect(page.getByText(entry, { exact: true })).toHaveCount(0);
  }
  await expectClean(page);
});

test("learning: a saved option is read back from the server", async ({
  browser,
}) => {
  const page = await pageAs(browser, "root");
  await page.goto("/#/system?tab=antispam");
  const field = page.getByLabel(/Bons messages requis/);
  await expect(field).toBeVisible();
  await expect(
    page.getByText(/Échantillons d’entraînement conservés : \d+/),
  ).toBeVisible();
  await field.fill("321");
  await page.getByRole("button", { name: "Enregistrer" }).last().click();
  await expect(page.getByText("Enregistré.").last()).toBeVisible();
  const stored = (await people.root.get("/api/admin/spam/learning")).json<{
    minHamSamples: number;
  }>();
  expect(stored.minHamSamples).toBe(321);
  await expectClean(page);
});

test("logs: the level and the text filter return the matching lines only, secrets masked", async ({
  browser,
}) => {
  const page = await pageAs(browser, "root");
  await page.goto("/#/system?tab=logs");
  await expect(page.getByText("auth.failed")).toBeVisible();
  await expect(page.getByText("imap.connection-start")).toBeVisible();

  await page.getByRole("tab", { name: "Erreurs" }).click();
  await expect(page.getByText("auth.failed")).toBeVisible();
  await expect(page.getByText("imap.connection-start")).toHaveCount(0);
  await expect(page.getByText("SECRET")).toHaveCount(0);

  await page.getByRole("tab", { name: "Tous" }).click();
  await page.getByLabel("Filtrer les journaux").fill("alice@");
  await page.getByRole("button", { name: "Filtrer", exact: true }).click();
  await expect(page.getByText("imap.connection-start")).toBeVisible();
  await expect(page.getByText("auth.failed")).toHaveCount(0);
  await expectClean(page);
});

test("logs: the levels are written in French, not as the server sends them", async ({
  browser,
}) => {
  const page = await pageAs(browser, "root");
  await page.goto("/#/system?tab=logs");
  await expect(page.getByText("auth.failed")).toBeVisible();
  await expect(page.getByText("Erreur", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("error", { exact: true })).toHaveCount(0);
  await expect(page.getByText("info", { exact: true })).toHaveCount(0);
  await expectClean(page);
});

test("logs at 390 px: the filter box and its button are 44 px touch targets", async ({
  browser,
}) => {
  const page = await pageAs(browser, "root", { width: 390, height: 844 });
  await page.goto("/#/system?tab=logs");
  const filter = page.getByLabel("Filtrer les journaux");
  await expect(filter).toBeVisible();
  expect((await filter.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(
    (await page
      .getByRole("button", { name: "Filtrer", exact: true })
      .boundingBox())!.height,
  ).toBeGreaterThanOrEqual(44);
  await expectClean(page);
});

test("certificates: the fixture certificates are listed with their state", async ({
  browser,
}) => {
  const page = await pageAs(browser, "root");
  await page.goto("/#/system?tab=certificates");
  await expect(page.getByText("mail.cosmohpi.com").first()).toBeVisible();
  await expect(page.getByText("Valide", { exact: true }).first()).toBeVisible();
  await expectClean(page);
});

test("the tabs are reachable at 390 px without a horizontal page scroll", async ({
  browser,
}) => {
  const page = await pageAs(browser, "root", { width: 390, height: 844 });
  await page.goto("/#/system");
  for (const tab of ["Rapports", "Antispam", "Journaux", "Certificats"]) {
    await page.getByRole("tab", { name: tab, exact: true }).click();
    await expect(
      page.getByRole("tab", { name: tab, exact: true }),
    ).toHaveAttribute("aria-selected", "true");
  }
  // Tables stack on a phone: none is clipped or scrolls sideways.
  for (const tab of ["reports", "certificates"]) {
    await page.goto(`/#/system?tab=${tab}`);
    await expect(page.locator("table").first()).toBeVisible();
    const clipped = await page.evaluate(
      () =>
        [...document.querySelectorAll('[data-slot="table-container"]')].filter(
          (el) => el.scrollWidth > el.clientWidth,
        ).length,
    );
    expect(clipped, tab).toBe(0);
  }
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("every tab loads without console error, page error, CSP violation or answer of 400 and above", async ({
  browser,
}) => {
  for (const size of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    const page = await pageAs(browser, "root", size);
    const loaded = {
      reports: "Reporter Inc",
      antispam: "Seuils",
      logs: "auth.failed",
      certificates: "mail.cosmohpi.com",
    };
    for (const [tab, text] of Object.entries(loaded)) {
      await page.goto(`/#/system?tab=${tab}`);
      await expect(page.getByText(text).first()).toBeVisible();
      await expectClean(page);
    }
  }
});
