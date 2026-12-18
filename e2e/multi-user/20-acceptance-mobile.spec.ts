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
  unique,
  type ActorKey,
} from "./support.ts";

// Acceptance run on a phone (L22 D60): the main actions of the application are
// replayed at 390 and 360 px. Each width is one run of the whole list: create,
// edit and delete a contact, a company, a deal, a task and a note; merge two
// contacts; search; open a message and start a reply; open a day of the
// calendar. Over each run: no console error, no uncaught error, no CSP
// violation, no answer >= 400, and the page never scrolls sideways.

test.describe.configure({ mode: "serial" });
// One run is a long list of actions, each waiting on state; none waits on the clock.
test.setTimeout(180_000);
test.use({ actionTimeout: 10_000 });

const people = actors();

type Problems = {
  consoleErrors: string[];
  pageErrors: string[];
  cspViolations: string[];
  badResponses: string[];
};

async function openPhone(
  browser: Browser,
  who: ActorKey,
  width: number,
): Promise<{ context: BrowserContext; page: Page; problems: Problems }> {
  const [name, ...value] = sessionCookies()[who].split("=");
  const context = await browser.newContext({
    viewport: { width, height: 780 },
    isMobile: true,
    hasTouch: true,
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
  const page = await context.newPage();
  const problems: Problems = {
    consoleErrors: [],
    pageErrors: [],
    cspViolations: [],
    badResponses: [],
  };
  page.on("console", (m) => {
    // The reader frame is sandboxed without scripts on purpose; the browser
    // reports the script the test runner injects there (tracing) as blocked.
    // Nothing of the app runs in that frame, so that message is not a defect.
    if (
      /^Blocked script execution in '[^']*\/render\?[^']*' because the document's frame is sandboxed/.test(
        m.text(),
      )
    )
      return;
    if (m.type() === "error") problems.consoleErrors.push(m.text());
  });
  page.on("pageerror", (e) => problems.pageErrors.push(e.message));
  page.on("response", (r) => {
    if (r.status() >= 400)
      problems.badResponses.push(`${r.status()} ${r.url()}`);
  });
  return { context, page, problems };
}

/**
 * Start recording the CSP violations of the page, read back with `cspViolations`.
 * Called once the application is loaded (every later move is a change of hash,
 * so the document stays). Neither an init script nor an exposed function: both
 * are injected in every frame, and the sandboxed mail frame refuses to run them
 * and logs an error of its own. A violation at load time is a console error too.
 */
const watchCsp = (page: Page) =>
  page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { __csp: string[] }).__csp = seen;
    document.addEventListener("securitypolicyviolation", (event) =>
      seen.push(`${event.violatedDirective} ${event.blockedURI}`),
    );
  });
const cspViolations = (page: Page) =>
  page.evaluate(() => (window as unknown as { __csp: string[] }).__csp);

const noSideScroll = async (page: Page) =>
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);

const clean: Problems = {
  consoleErrors: [],
  pageErrors: [],
  cspViolations: [],
  badResponses: [],
};

type Row = { id: number } & Record<string, unknown>;
const rows = async (path: string) =>
  (await people.a.get(`${path}?limit=1000`)).json<Row[]>();

/** The deletion is undoable: it reaches the server once the undo window closes. */
const deletion = (page: Page, path: RegExp) =>
  page.waitForResponse(
    (r) =>
      path.test(new URL(r.url()).pathname) &&
      r.request().method() === "DELETE" &&
      r.status() < 300,
    { timeout: 20_000 },
  );

// A tap lifts the finger; Playwright's mouse stays where it clicked. The undo
// toast that then appears under it counts as hovered, and sonner pauses a
// hovered toast's timer, so the DELETE (sent when the toast closes) never
// fires. Move the pointer off the toast like a lifted finger.
const releasePointer = (page: Page) => page.mouse.move(0, 0);

for (const width of [390, 360]) {
  test(`the main actions work at ${width} px`, async ({ browser }) => {
    const { context, page, problems } = await openPhone(browser, "a", width);
    const tag = unique("Recette");
    const first = `Prénom${width}`;
    const last = tag;
    let contactId = 0;

    await test.step("contact: create, edit", async () => {
      await page.goto("/#/contacts/create");
      await watchCsp(page);
      await page.getByRole("textbox", { name: "Prénom" }).fill(first);
      await page.getByRole("textbox", { name: "Nom", exact: true }).fill(last);
      await page
        .getByRole("textbox", { name: "E-mail" })
        .fill(`${tag.replace(/\s/g, "")}@example.test`);
      await noSideScroll(page);
      await page.getByRole("button", { name: "Enregistrer" }).click();
      await expect(
        page.getByRole("heading", { name: `${first} ${last}`, level: 1 }),
      ).toBeVisible();
      // One title carries the name; the only other occurrence is the current
      // crumb of the shared PageHeader (0e85499), not a second title.
      await expect(
        page.getByRole("heading", { name: `${first} ${last}` }),
      ).toHaveCount(1);
      await expect(
        page.getByText(`${first} ${last}`, { exact: true }),
      ).toHaveCount(2);
      await expect(
        page
          .locator('[data-slot="breadcrumb-page"]')
          .getByText(`${first} ${last}`, {
            exact: true,
          }),
      ).toHaveCount(1);
      if (process.env.MOB_SHOTS_DIR)
        await page.screenshot({
          path: `${process.env.MOB_SHOTS_DIR}/M14-contact__${width}.png`,
        });
      await noSideScroll(page);
      const made = (await rows("/api/contacts")).find(
        (c) => c.last_name === last,
      );
      expect(made).toBeDefined();
      contactId = made!.id;

      await page.getByRole("button", { name: "Plus d'actions" }).click();
      await page.getByRole("menuitem", { name: "Modifier" }).click();
      await page.getByLabel("Titre").fill("Directrice");
      await page.getByRole("button", { name: "Enregistrer" }).click();
      await expect
        .poll(
          async () =>
            (await people.a.get(`/api/contacts/${contactId}`)).json<Row>()
              .title,
        )
        .toBe("Directrice");
      await noSideScroll(page);
    });

    await test.step("note: add, edit, delete", async () => {
      await page.goto(`/#/contacts/${contactId}/show`);
      const save = page.getByRole("button", { name: "Enregistrer" });
      const field = page.getByRole("textbox", { name: "Ajouter une note" });
      await page.getByRole("button", { name: "Noter" }).click();
      await field.fill("Première note");
      await save.click();
      await expect(save).toHaveCount(0);
      await expect(page.getByText("Première note")).toBeVisible();
      await noSideScroll(page);

      await page.getByRole("button", { name: "Modifier la note" }).click();
      await field.fill("Note corrigée");
      await save.click();
      await expect(save).toHaveCount(0);
      await expect(page.getByText("Note corrigée")).toBeVisible();
      await noSideScroll(page);

      await page.getByRole("button", { name: "Modifier la note" }).click();
      await page.getByRole("button", { name: "Ouvrir le menu" }).click();
      const deleted = deletion(page, /\/api\/contact_notes\/\d+$/);
      await page.getByRole("menuitem", { name: "Supprimer" }).click();
      await releasePointer(page);
      await deleted;
      expect(
        (await rows("/api/contact_notes")).filter(
          (n) => n.contact_id === contactId,
        ),
      ).toEqual([]);
    });

    await test.step("search: the palette finds the contact", async () => {
      await page.goto("/#/");
      await page.getByRole("button", { name: "Rechercher" }).click();
      await page.getByRole("combobox").fill(last);
      await page.getByRole("option", { name: new RegExp(last) }).click();
      await expect(
        page.getByRole("heading", { name: `${first} ${last}`, level: 1 }),
      ).toBeVisible();
      await noSideScroll(page);
    });

    await test.step("contact: merge with a duplicate", async () => {
      const twin = await people.a.post("/api/contacts", {
        first_name: first,
        last_name: last,
        email_jsonb: [{ email: `twin-${width}@example.test`, type: "Work" }],
      });
      expect(twin.status).toBe(201);
      const twinId = twin.json<Row>().id;

      await page.goto(`/#/contacts/${contactId}/show`);
      await page.getByRole("button", { name: "Plus d'actions" }).click();
      await page.getByRole("menuitem", { name: "Fusionner" }).click();
      const dialog = page.getByRole("dialog", {
        name: "Fusionner les contacts",
      });
      await expect(dialog).toBeVisible();
      await noSideScroll(page);
      await dialog
        .getByRole("button", { name: "Fusionner les contacts" })
        .click();
      await expect(dialog).toBeHidden();

      // The duplicate is kept, the first record is gone.
      const left = (await rows("/api/contacts")).filter(
        (c) => c.last_name === last,
      );
      expect(left.map((c) => c.id)).toEqual([twinId]);
      contactId = twinId;
    });

    await test.step("contact: delete", async () => {
      await page.goto(`/#/contacts/${contactId}/show`);
      const deleted = deletion(page, /\/api\/contacts\/\d+$/);
      await page.getByRole("button", { name: "Plus d'actions" }).click();
      await page.getByRole("menuitem", { name: "Supprimer" }).click();
      await releasePointer(page);
      await deleted;
      expect(
        (await rows("/api/contacts")).filter((c) => c.last_name === last),
      ).toEqual([]);
    });

    const company = unique("Entreprise");
    let companyId = 0;
    await test.step("company: create, edit, delete", async () => {
      await page.goto("/#/companies/create");
      await page.getByLabel("Nom de l'entreprise").fill(company);
      await noSideScroll(page);
      await page.getByRole("button", { name: "Créer une entreprise" }).click();
      await expect(
        page.getByRole("heading", { name: company, level: 1 }),
      ).toBeVisible();
      companyId = (await rows("/api/companies")).find(
        (c) => c.name === company,
      )!.id;

      await page.getByRole("link", { name: "Modifier l'entreprise" }).click();
      await page.getByLabel("Nom de l'entreprise").fill(`${company} bis`);
      await page.getByRole("button", { name: "Enregistrer" }).click();
      await expect(
        page.getByRole("heading", { name: `${company} bis`, level: 1 }),
      ).toBeVisible();
      await expect
        .poll(
          async () =>
            (await people.a.get(`/api/companies/${companyId}`)).json<Row>()
              .name,
        )
        .toBe(`${company} bis`);
      await noSideScroll(page);

      const deleted = deletion(page, /\/api\/companies\/\d+$/);
      await page.getByRole("button", { name: "Supprimer" }).click();
      await releasePointer(page);
      await deleted;
      expect((await people.a.get(`/api/companies/${companyId}`)).status).toBe(
        404,
      );
    });

    // The deal and the task need a company and a contact that outlive the steps above.
    const holder = await people.a.post("/api/companies", {
      name: unique("Client"),
    });
    const holderId = holder.json<Row>().id;
    const holderName = holder.json<Row>().name as string;
    const person = await people.a.post("/api/contacts", {
      first_name: "Tâche",
      last_name: unique("Contact"),
      email_jsonb: [],
    });
    const personLast = person.json<Row>().last_name as string;

    const deal = unique("Affaire acceptance-mobile");
    await test.step("deal: create, edit, delete", async () => {
      await page.goto("/#/deals/create");
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.getByLabel("Nom", { exact: false }).first().fill(deal);
      await page.getByRole("combobox", { name: /Entreprise/ }).click();
      await page.getByRole("option", { name: holderName }).click();
      await noSideScroll(page);
      await page.getByRole("button", { name: "Enregistrer" }).click();
      await expect(
        page.getByRole("dialog", { name: "Création : Affaire" }),
      ).toBeHidden();
      const made = (await rows("/api/deals")).find((d) => d.name === deal)!;

      await page.goto(`/#/deals/${made.id}/show`);
      await expect(
        page.getByRole("dialog").locator("[data-page-header-title]"),
      ).toHaveText(deal);
      await page.getByRole("link", { name: "Éditer" }).click();
      await page
        .getByLabel("Nom", { exact: false })
        .first()
        .fill(`${deal} bis`);
      await page.getByRole("button", { name: "Enregistrer" }).click();
      await expect(
        page.getByRole("dialog").locator("[data-page-header-title]"),
      ).toHaveText(`${deal} bis`);
      expect(
        (await people.a.get(`/api/deals/${made.id}`)).json<Row>().name,
      ).toBe(`${deal} bis`);
      await noSideScroll(page);

      await page.getByRole("link", { name: "Éditer" }).click();
      const deleted = deletion(page, /\/api\/deals\/\d+$/);
      await page.getByRole("button", { name: "Supprimer" }).click();
      await releasePointer(page);
      await deleted;
      expect((await people.a.get(`/api/deals/${made.id}`)).status).toBe(404);
    });

    const task = unique("Appeler acceptance-mobile");
    await test.step("task: create, edit, delete", async () => {
      await page.goto("/#/tasks");
      await page.getByRole("button", { name: "Nouvelle tâche" }).click();
      await page.getByLabel("Description").fill(task);
      await page.getByRole("combobox", { name: "Contact" }).click();
      await page.getByRole("option", { name: new RegExp(personLast) }).click();
      await noSideScroll(page);
      await page.getByRole("button", { name: "Enregistrer" }).click();
      await expect(
        page.getByRole("button", { name: "Enregistrer" }),
      ).toHaveCount(0);
      const main = page.locator("#main-content");
      await expect(main.getByText(task)).toBeVisible();

      const menuOf = (text: string) =>
        page
          .locator("#main-content div")
          .filter({ has: page.getByText(text, { exact: true }) })
          .filter({
            has: page.getByRole("button", { name: "Actions de tâche" }),
          })
          .last()
          .getByRole("button", { name: "Actions de tâche" });
      await menuOf(task).click();
      await page.getByRole("menuitem", { name: "Éditer" }).click();
      await page.getByLabel("Description").fill(`${task} bis`);
      await page.getByRole("button", { name: "Enregistrer" }).click();
      await expect(main.getByText(`${task} bis`)).toBeVisible();
      await noSideScroll(page);

      await menuOf(`${task} bis`).click();
      const deleted = deletion(page, /\/api\/tasks\/\d+$/);
      await page.getByRole("menuitem", { name: "Supprimer" }).click();
      await releasePointer(page);
      await deleted;
      expect(
        (await rows("/api/tasks")).filter((t) =>
          String(t.text).startsWith(task),
        ),
      ).toEqual([]);
    });

    await test.step("mail: open a message, start a reply", async () => {
      // The default fixture message has no HTML part; the reader gets a plain document.
      await page.route("**/messages/*/render*", (route) =>
        route.fulfill({
          contentType: "text/html; charset=utf-8",
          headers: { "content-security-policy": "default-src 'none'" },
          body: "<!doctype html><body><p>Hello</p></body>",
        }),
      );
      await page.goto("/#/mail");
      await page.getByRole("button", { name: "Quote for A" }).click();
      await expect(
        page.getByRole("region", { name: "Détail du message" }),
      ).toBeVisible();
      await noSideScroll(page);
      await page.getByRole("button", { name: "Répondre", exact: true }).click();
      await expect(
        page.getByRole("button", { name: "Envoyer", exact: true }),
      ).toBeVisible();
      await page.waitForLoadState("networkidle");
      await noSideScroll(page);
      // Add a recipient when the reply did not prefill one, then send.
      const to = page.getByRole("combobox", { name: "À" });
      if (
        (await page.getByRole("button", { name: /^Retirer/ }).count()) === 0
      ) {
        await to.fill("reply-target@example.test");
        await page.keyboard.press("Enter");
      }
      const sent = page.waitForResponse(
        (r) =>
          /\/api\/mail\/accounts\/[^/]+\/send$/.test(r.url()) &&
          r.request().method() === "POST",
      );
      await page.getByRole("button", { name: "Envoyer", exact: true }).click();
      expect((await sent).status()).toBe(200);
      await expect(page.getByText("Message envoyé.")).toBeAttached();
    });

    await test.step("calendar: open a day", async () => {
      await page.goto("/#/calendar");
      const day = page.getByRole("button", { name: /^Ouvrir / }).first();
      const label = (await day.getAttribute("aria-label")) ?? "";
      // The label is "Ouvrir <full date>", e.g. "Ouvrir jeudi 10 décembre 2026",
      // or "Ouvrir <full date>, N événement(s)" on days that carry events
      // (MonthView.tsx / crm.calendar.open_day_events). Only the date part is
      // the heading, matched exactly so "1 décembre 2026" cannot match
      // "11 décembre 2026".
      const fullDate = /^Ouvrir (.+?)(?:, \d+ événements?)?$/.exec(label)![1]!;
      await day.tap();
      // The period title is the aria-live level-2 heading; the level-1 heading
      // is the sr-only "Agenda" landmark label and carries no date.
      await expect(
        page.getByRole("heading", { level: 2, name: fullDate, exact: true }),
      ).toBeVisible();
      await noSideScroll(page);
    });

    // Leave nothing behind for the next width.
    await people.a.delete(`/api/companies/${holderId}`);
    await people.a.delete(`/api/contacts/${person.json<Row>().id}`);

    problems.cspViolations.push(...(await cspViolations(page)));
    expect(problems).toEqual(clean);
    await context.close();
  });
}
