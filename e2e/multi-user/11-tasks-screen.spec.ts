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
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";

// The Tâches screen and the notes of a contact record (UX-Tasks), through the
// page signed in as user A, at phone width (390 px) first: create, complete and
// filter a task, add and edit a note. Touch targets are at least 44 px, the
// page never scrolls sideways, nothing is cut off. The contact and B's task are
// created through the HTTP surface (the contact lands in the shared address
// book of the Stalwart fixture).

test.describe.configure({ mode: "serial" });

const people = actors();
const colleagueTask = unique("Tâche de B");
let contactId = 0;
const contactName = { first: "Ada", last: unique("Lovelace tasks-screen") };

type Task = {
  id: number;
  text: string;
  owner_id: number;
  done_date: string | null;
};

async function seed() {
  const contact = await people.a.post("/api/contacts", {
    first_name: contactName.first,
    last_name: contactName.last,
    email_jsonb: [],
  });
  expect(contact.status).toBe(201);
  contactId = contact.json<{ id: number }>().id;
  const task = await people.b.post("/api/tasks", {
    contact_id: contactId,
    type: "none",
    text: colleagueTask,
    due_date: new Date(Date.now() + 2 * 86_400_000).toISOString(),
  });
  expect(task.status).toBe(201);
}

async function sessionContext(
  browser: Browser,
  viewport: { width: number; height: number },
): Promise<BrowserContext> {
  const [name, ...value] = sessionCookies().a.split("=");
  const ctx = await browser.newContext({
    viewport,
    locale: "fr-FR",
    hasTouch: viewport.width < 760,
    extraHTTPHeaders: { "x-forwarded-for": freshAddress() },
  });
  await ctx.addCookies([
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
  return ctx;
}

/** Listens for the four kinds of load problem (UA 4). */
function watchLoad(target: Page) {
  const problems = {
    consoleErrors: [] as string[],
    pageErrors: [] as string[],
    cspViolations: [] as string[],
    badResponses: [] as string[],
  };
  target.on("console", (message) => {
    if (message.type() === "error") problems.consoleErrors.push(message.text());
  });
  target.on("pageerror", (error) => problems.pageErrors.push(error.message));
  target.on("response", (response: Response) => {
    if (response.status() >= 400)
      problems.badResponses.push(`${response.status()} ${response.url()}`);
  });
  void target.exposeFunction("__reportCsp", (blocked: string) =>
    problems.cspViolations.push(blocked),
  );
  void target.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      (window as unknown as Record<string, (b: string) => void>).__reportCsp(
        event.blockedURI,
      );
    });
  });
  return problems;
}

const clean = {
  consoleErrors: [],
  pageErrors: [],
  cspViolations: [],
  badResponses: [],
};

/** Interactive elements on screen narrower or shorter than 44 px, and sideways overflow. */
async function layoutProblems(page: Page) {
  return page.evaluate(() => {
    const small: string[] = [];
    const selector =
      "button, a[href], input:not([type=hidden]), select, textarea, [role=tab], [role=menuitem], [role=checkbox], [role=combobox], [role=option]";
    for (const el of document.querySelectorAll<HTMLElement>(selector)) {
      const style = getComputedStyle(el);
      if (style.visibility === "hidden" || style.display === "none") continue;
      // Only the screen and the top bar; the sidebar belongs to the shell parcel.
      // (Dialogs and sheets are portalled out of both, so they are kept too.)
      if (el.closest("nav, aside") || el.classList.contains("sr-only"))
        continue;
      if (el.matches("a[href='/'], a[href='#/'], [aria-hidden=true]")) continue;
      // A checkbox is operated through its 44 px label.
      const target =
        el.getAttribute("role") === "checkbox"
          ? (el.closest("label") ?? el)
          : el;
      const box = target.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      if (box.bottom < 0 || box.top > window.innerHeight * 4) continue;
      if (Math.round(box.width) < 44 || Math.round(box.height) < 44)
        small.push(
          `${el.outerHTML.slice(0, 160)} ${el.tagName.toLowerCase()} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 30)}" ${Math.round(box.width)}x${Math.round(box.height)}`,
        );
    }
    return {
      small,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
}

const tasksOf = async () =>
  (await people.a.get("/api/tasks?limit=1000")).json<Task[]>();

test.beforeAll(async () => {
  await seed();
});

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
  { width: 360, height: 780 },
]) {
  test(`the tasks screen loads cleanly at ${viewport.width} px`, async ({
    browser,
  }) => {
    const ctx = await sessionContext(browser, viewport);
    const page = await ctx.newPage();
    const problems = watchLoad(page);

    await page.goto("/#/tasks");
    await expect(
      page.getByRole("heading", { name: "Tâches", level: 1 }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Mes tâches", exact: true }),
    ).toBeVisible();
    await page.waitForLoadState("networkidle");

    expect(problems).toEqual(clean);
    const layout = await layoutProblems(page);
    expect(layout.overflow).toBeLessThanOrEqual(0);
    if (viewport.width < 760) expect(layout.small).toEqual([]);
    await ctx.close();
  });
}

for (const width of [390, 360]) {
  test(`the start page keeps a 16 px side gutter at ${width} px`, async ({
    browser,
  }) => {
    const ctx = await sessionContext(browser, { width, height: 780 });
    const page = await ctx.newPage();
    await page.goto("/#/");
    const title = page.getByRole("heading", { name: "Accueil", level: 1 });
    await expect(title).toBeVisible();
    expect((await title.boundingBox())!.x).toBe(16);
    await ctx.close();
  });
}

test.describe("on a phone, 390 px", () => {
  const viewport = { width: 390, height: 844 };

  test("a task is created, completed and filtered", async ({ browser }) => {
    const ctx = await sessionContext(browser, viewport);
    const page = await ctx.newPage();
    const problems = watchLoad(page);
    const text = unique("Appeler tasks-screen");
    await page.goto("/#/tasks");

    await page.getByRole("button", { name: "Nouvelle tâche" }).click();
    await page.getByLabel("Description").fill(text);
    await page.getByRole("combobox", { name: "Contact" }).click();
    await page
      .getByRole("option", { name: new RegExp(contactName.last) })
      .click();
    await expect(page.getByRole("listbox")).toHaveCount(0);
    const form = await layoutProblems(page);
    expect(form.overflow).toBeLessThanOrEqual(0);
    expect(form.small).toEqual([]);
    await page.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.getByRole("button", { name: "Enregistrer" })).toHaveCount(
      0,
    );

    await expect(page.locator("#main-content").getByText(text)).toBeVisible();
    const created = (await tasksOf()).find((task) => task.text === text)!;
    expect(created.owner_id).toBeDefined();
    expect(created.done_date).toBeNull();

    // "Mes tâches" shows mine and not B's; "Toutes les tâches" shows both.
    await expect(
      page.locator("#main-content").getByText(colleagueTask),
    ).toHaveCount(0);
    await page
      .getByRole("button", { name: "Toutes les tâches", exact: true })
      .click();
    await expect(
      page.locator("#main-content").getByText(colleagueTask),
    ).toBeVisible();
    await page.getByRole("button", { name: "Mes tâches", exact: true }).click();
    await expect(
      page.locator("#main-content").getByText(colleagueTask),
    ).toHaveCount(0);

    const layout = await layoutProblems(page);
    expect(layout.overflow).toBeLessThanOrEqual(0);
    expect(layout.small).toEqual([]);

    // D24: due dates follow the application locale, 24-hour clock, no seconds.
    // A task due now reads "Aujourd’hui, hh:mm" (UI-21 relative due date).
    const main = page.locator("#main-content");
    await expect(main).toContainText(/Aujourd’hui, \d{2}:\d{2}(?!:)/);
    expect(await main.innerText()).not.toMatch(/\bAM\b|\bPM\b|\d:\d{2}:\d{2}/);

    await page
      .locator("#main-content div")
      .filter({ has: page.getByText(text, { exact: true }) })
      .filter({ has: page.getByRole("checkbox") })
      .last()
      .getByRole("checkbox")
      .first()
      .click();
    await expect
      .poll(
        async () =>
          (await tasksOf()).find((t) => t.id === created.id)?.done_date,
      )
      .toBeTruthy();

    // D25: the ticked task moves to its own section, never under "En retard".
    await expect(
      page.getByText("Terminées récemment", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText("En retard", { exact: true })).toHaveCount(0);
    const done = await layoutProblems(page);
    expect(done.small).toEqual([]);

    expect(problems).toEqual(clean);
    await ctx.close();
  });

  test("a completed task offers Annuler that reopens it, with relative due dates", async ({
    browser,
  }) => {
    const ctx = await sessionContext(browser, viewport);
    const page = await ctx.newPage();
    const problems = watchLoad(page);
    const day = 86_400_000;
    const tomorrow = unique("Demain");
    const late = unique("Retard tasks-screen");
    for (const [text, offset] of [
      [tomorrow, day],
      [late, -2 * day],
    ] as const) {
      const created = await people.a.post("/api/tasks", {
        contact_id: contactId,
        type: "call",
        text,
        due_date: new Date(Date.now() + offset).toISOString(),
      });
      expect(created.status).toBe(201);
    }
    await page.goto("/#/tasks");
    const main = page.locator("#main-content");

    // Two-level row: relative due date (red when overdue) and the type icon.
    await expect(main.getByText(tomorrow)).toBeVisible();
    await expect(main).toContainText(/Demain, \d{2}:\d{2}/);
    const overdue = main.getByText("En retard de 2 j");
    await expect(overdue).toBeVisible();
    await expect(overdue).toHaveClass(/text-destructive/);
    await expect(
      main.getByRole("img", { name: "Appel" }).first(),
    ).toBeVisible();

    // Checking shows a toast with Annuler; Annuler reopens the task.
    const doneDate = async () =>
      (await tasksOf()).find((task) => task.text === tomorrow)?.done_date;
    await page
      .getByRole("checkbox", {
        name: `Marquer « ${tomorrow} » comme terminée`,
      })
      .click();
    await expect(
      page.getByText("Tâche terminée", { exact: true }),
    ).toBeVisible();
    await expect.poll(doneDate).toBeTruthy();
    await page.getByRole("button", { name: "Annuler", exact: true }).click();
    await expect.poll(doneDate).toBeNull();

    expect(problems).toEqual(clean);
    await ctx.close();
  });

  test("a note is added and edited in the contact record", async ({
    browser,
  }) => {
    const ctx = await sessionContext(browser, viewport);
    const page = await ctx.newPage();
    const problems = watchLoad(page);
    const note = unique("Note");
    await page.goto(`/#/contacts/${contactId}/show`);

    const save = page.getByRole("button", { name: "Enregistrer" });
    const expectTouchable = async () => {
      const layout = await layoutProblems(page);
      expect(layout.overflow).toBeLessThanOrEqual(0);
      expect(layout.small).toEqual([]);
    };
    await expectTouchable();

    await page.getByRole("button", { name: "Noter" }).click();
    const field = page.getByRole("textbox", { name: "Ajouter une note" });
    await field.fill(note);
    await expectTouchable();
    await save.click();
    await expect(save).toHaveCount(0);

    // Saving opens the note itself, with its edit button.
    await expect(page.getByText(note)).toBeVisible();
    await expectTouchable();
    await page.getByRole("button", { name: "Modifier la note" }).click();
    await field.fill(`${note} bis`);
    await expectTouchable();
    await save.click();
    await expect(save).toHaveCount(0);
    await expect(page.getByText(`${note} bis`)).toBeVisible();
    await expectTouchable();

    const notes = (await people.a.get(`/api/contact_notes?limit=1000`)).json<
      { contact_id: number; text: string }[]
    >();
    expect(
      notes.filter((n) => n.contact_id === contactId).map((n) => n.text),
    ).toEqual([`${note} bis`]);
    expect(problems).toEqual(clean);
    await ctx.close();
  });
});
