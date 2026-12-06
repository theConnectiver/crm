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
import { PHONE_MAX_WIDTH, UI_WIDTHS } from "../support/uiProbe.ts";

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

const storedScore = async () =>
  (await people.root.get("/api/admin/spam/settings")).json<{
    scoreSpam: number;
  }>().scoreSpam;

test("thresholds: a score step is saved at once and survives a reload", async ({
  browser,
}) => {
  const page = await pageAs(browser, "root");
  await page.goto("/#/system?tab=antispam");
  const group = page.getByRole("group", { name: /Classer en pourriel/ });
  await expect(group).toBeVisible();
  const next = (await storedScore()) + 0.5;
  await group.getByRole("button", { name: /Augmenter/ }).click();
  await expect(page.getByText("Enregistré.").first()).toBeVisible();
  await expect.poll(storedScore).toBe(next);

  await page.reload();
  await expect(
    page.getByRole("group", { name: /Classer en pourriel/ }).locator("output"),
  ).toHaveText(String(next).replace(".", ","));
  await expectClean(page);
});

test("antispam: a switch sends one PATCH and shows one toast, with no save button", async ({
  browser,
}) => {
  const page = await pageAs(browser, "root");
  const patches: string[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "PATCH" &&
      request.url().includes("/api/admin/spam/")
    ) {
      patches.push(
        `${new URL(request.url()).pathname} ${request.postData() ?? ""}`,
      );
    }
  });
  await page.goto("/#/system?tab=antispam");
  const trust = page.getByRole("switch", {
    name: "Faire confiance aux réponses à vos messages",
  });
  await expect(trust).toBeVisible();
  await expect(page.getByRole("button", { name: /Enregistrer/ })).toHaveCount(
    0,
  );
  const was = (await trust.getAttribute("aria-checked")) === "true";
  await trust.click();
  await expect(
    page.locator("[data-sonner-toast]").filter({ hasText: "Enregistré." }),
  ).toHaveCount(1);
  await expect(trust).toHaveAttribute("aria-checked", String(!was));
  expect(patches).toEqual([
    `/api/admin/spam/settings ${JSON.stringify({ trustReplies: !was })}`,
  ]);
  // Put the option back for the other specs.
  await trust.click();
  await expect.poll(() => patches.length).toBe(2);
  await expectClean(page);
});

test("antispam: a failed load shows the error state, and Réessayer loads the options", async ({
  browser,
}) => {
  const page = await pageAs(browser, "root");
  await page.route("**/api/admin/spam/settings", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: "{}",
    }),
  );
  await page.goto("/#/system?tab=antispam");
  await expect(
    page.getByText("Impossible de charger les données"),
  ).toBeVisible();
  await page.unroute("**/api/admin/spam/settings");
  await page.getByRole("button", { name: "Réessayer" }).click();
  await expect(
    page.getByRole("switch", { name: "Filtre antispam activé" }),
  ).toBeVisible();
});

for (const size of UI_WIDTHS) {
  test(`antispam at ${size.width} px: grouped switch and stepper rows, no checkbox, no native select, French only`, async ({
    browser,
  }) => {
    const page = await pageAs(browser, "root", size);
    await page.goto("/#/system?tab=antispam");
    await expect(
      page.getByRole("switch", { name: "Filtre antispam activé" }),
    ).toBeVisible();
    await expect(
      page.getByRole("switch", {
        name: "Apprendre les pourriels reçus sur des adresses pièges",
      }),
    ).toBeVisible();
    await expect(page.getByRole("checkbox")).toHaveCount(0);
    await expect(page.locator("select")).toHaveCount(0);
    expect(await page.getByRole("switch").count()).toBeGreaterThanOrEqual(5);
    for (const heading of [
      "Seuils",
      "Toujours autoriser et toujours bloquer",
      "Apprentissage",
    ]) {
      await expect(
        page.getByRole("heading", { name: heading, level: 2 }),
      ).toBeVisible();
    }
    await expect(page.getByRole("tabpanel")).not.toContainText(
      /Thresholds|Learning|Always allow|Spam filter|Save/,
    );

    // The first switch row is exactly 56 px; every row is at least 56 px.
    const first = await page
      .locator('[data-slot="switch-row"]')
      .first()
      .boundingBox();
    expect(Math.round(first!.height)).toBe(56);
    const heights = await page
      .locator('[data-slot="switch-row"], [data-slot="stepper-row"]')
      .evaluateAll((rows) =>
        rows.map((row) => row.getBoundingClientRect().height),
      );
    expect(heights.length).toBeGreaterThanOrEqual(12);
    for (const height of heights) expect(height).toBeGreaterThanOrEqual(56);

    if (size.width <= PHONE_MAX_WIDTH) {
      const small = await page.getByRole("tabpanel").evaluate((panel) =>
        [
          ...panel.querySelectorAll(
            'button, [role="switch"], [role="combobox"], input:not([aria-hidden="true"])',
          ),
        ]
          .map((el) => ({ el, box: el.getBoundingClientRect() }))
          .filter(
            ({ box }) =>
              box.width > 0 &&
              box.height > 0 &&
              (box.width + 0.5 < 44 || box.height + 0.5 < 44),
          )
          .map(
            ({ el, box }) =>
              `${el.tagName} ${el.getAttribute("aria-label") ?? ""} ${Math.round(box.width)}x${Math.round(box.height)}`,
          ),
      );
      expect(small).toEqual([]);
    }
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await expectClean(page);
  });
}

const listedAddresses = async (path: string) =>
  (await people.root.get(path))
    .json<{ address: string }[]>()
    .map((entry) => entry.address);

test("allow and block lists: an IP and a sender are added then removed after the undo toast", async ({
  browser,
}) => {
  const page = await pageAs(browser, "root");
  await page.goto("/#/system?tab=antispam");
  const allow = page.getByLabel("Adresse, domaine ou IP à autoriser");
  await expect(allow).toBeVisible();

  await allow.fill("198.51.100.77");
  await page.getByRole("button", { name: "Ajouter" }).first().click();
  await expect(page.getByText("198.51.100.77", { exact: true })).toBeVisible();
  await allow.fill("ami.example");
  await page.getByRole("button", { name: "Ajouter" }).first().click();
  await expect(page.getByText("@ami.example", { exact: true })).toBeVisible();

  const block = page.getByLabel("Adresse, domaine ou IP à bloquer");
  await block.fill("203.0.113.99");
  await page.getByRole("button", { name: "Ajouter" }).last().click();
  await expect(page.getByText("203.0.113.99", { exact: true })).toBeVisible();

  expect(await listedAddresses("/api/admin/spam/ips/allow")).toContain(
    "198.51.100.77",
  );

  await page.reload();
  await expect(page.getByText("@ami.example", { exact: true })).toBeVisible();
  for (const entry of ["198.51.100.77", "@ami.example", "203.0.113.99"]) {
    await page.getByRole("button", { name: `Retirer ${entry}` }).click();
    await expect(page.getByText(entry, { exact: true })).toHaveCount(0);
  }
  // The server is called only when the toasts end (6 s).
  await expect
    .poll(
      async () =>
        [
          ...(await listedAddresses("/api/admin/spam/ips/allow")),
          ...(await listedAddresses("/api/admin/spam/ips/block")),
          ...(await listedAddresses(
            "/api/admin/spam/accounts/acc-root/senders/allow",
          )),
        ].filter((address) =>
          ["198.51.100.77", "@ami.example", "203.0.113.99"].includes(address),
        ),
      { timeout: 20_000 },
    )
    .toEqual([]);
  await expectClean(page);
});

test("allow list: Annuler brings a removed entry back and nothing is deleted", async ({
  browser,
}) => {
  const page = await pageAs(browser, "root");
  await page.goto("/#/system?tab=antispam");
  await page
    .getByLabel("Adresse, domaine ou IP à autoriser")
    .fill("198.51.100.88");
  await page.getByRole("button", { name: "Ajouter" }).first().click();
  const row = page.getByText("198.51.100.88", { exact: true });
  await expect(row).toBeVisible();

  await page.getByRole("button", { name: "Retirer 198.51.100.88" }).click();
  await expect(row).toHaveCount(0);
  await page
    .locator("[data-sonner-toast]")
    .getByRole("button", { name: "Annuler" })
    .click();
  await expect(row).toBeVisible();
  expect(await listedAddresses("/api/admin/spam/ips/allow")).toContain(
    "198.51.100.88",
  );

  // Clean up for the other specs.
  await page.getByRole("button", { name: "Retirer 198.51.100.88" }).click();
  await expect
    .poll(() => listedAddresses("/api/admin/spam/ips/allow"), {
      timeout: 20_000,
    })
    .not.toContain("198.51.100.88");
});

test("learning: a saved step is read back from the server", async ({
  browser,
}) => {
  const page = await pageAs(browser, "root");
  await page.goto("/#/system?tab=antispam");
  const group = page.getByRole("group", { name: /Bons messages requis/ });
  await expect(group).toBeVisible();
  await expect(
    page.getByText(/Échantillons d’entraînement conservés : \d+/),
  ).toBeVisible();
  const storedMin = async () =>
    (await people.root.get("/api/admin/spam/learning")).json<{
      minHamSamples: number;
    }>().minHamSamples;
  const next = (await storedMin()) + 10;
  await group.getByRole("button", { name: /Augmenter/ }).click();
  await expect(page.getByText("Enregistré.").first()).toBeVisible();
  await expect.poll(storedMin).toBe(next);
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
