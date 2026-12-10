import {
  expect,
  test,
  type Browser,
  type BrowserContext,
} from "@playwright/test";
import {
  actors,
  baseUrl,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";

// UI-24: the due date of a task is chosen with the French 24 h picker and the
// quick chips (Aujourd'hui, Demain, Semaine prochaine), never a native
// datetime-local input, at 1440, 430, 390 and 360 px. The picker targets are at
// least 44 px under 768 px and the page never scrolls sideways.

test.describe.configure({ mode: "serial" });

const people = actors();
const contactLast = unique("Lovelace task-due-date");

type Task = { id: number; text: string; due_date: string | null };

test.beforeAll(async () => {
  const contact = await people.a.post("/api/contacts", {
    first_name: "Ada",
    last_name: contactLast,
    email_jsonb: [],
  });
  expect(contact.status).toBe(201);
});

async function signedIn(
  browser: Browser,
  viewport: { width: number; height: number },
): Promise<BrowserContext> {
  const [name, ...value] = sessionCookies().a.split("=");
  const ctx = await browser.newContext({
    viewport,
    locale: "en-US",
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

for (const [width, height] of [
  [1440, 900],
  [430, 932],
  [390, 844],
  [360, 780],
] as const) {
  test(`a task gets its due date from the French picker at ${width} px`, async ({
    browser,
  }) => {
    const ctx = await signedIn(browser, { width, height });
    const page = await ctx.newPage();
    const text = unique("Relancer task-due-date");
    await page.goto("/#/tasks");
    await page.getByRole("button", { name: "Nouvelle tâche" }).click();

    // No native date-time input anywhere, even with an en-US browser locale.
    await expect(page.getByLabel("Description")).toBeVisible();
    await expect(page.locator('input[type="datetime-local"]')).toHaveCount(0);

    const trigger = page.getByRole("button", { name: /Date d.échéance/ });
    await expect(trigger).toBeVisible();
    // French text, 24 h clock, no AM/PM
    await expect(trigger).toHaveText(/\d{1,2} \p{L}+\.? \d{4}, \d{2}:\d{2}$/u);
    await expect(trigger).not.toHaveText(/AM|PM/);

    await trigger.click();
    const demain = page.getByRole("button", { name: "Demain", exact: true });
    await expect(demain).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Aujourd'hui", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Semaine prochaine", exact: true }),
    ).toBeVisible();
    if (width < 768) {
      for (const chip of [
        demain,
        page.getByRole("button", { name: "Aujourd'hui", exact: true }),
        page.getByRole("button", { name: "Semaine prochaine", exact: true }),
      ]) {
        expect((await chip.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
    }
    await demain.click();
    if (width < 768) {
      await page.getByRole("button", { name: "Valider", exact: true }).click();
    } else {
      await trigger.click();
    }

    await page.getByLabel("Description").fill(text);
    await page.getByRole("combobox", { name: "Contact" }).click();
    await page.getByRole("option", { name: new RegExp(contactLast) }).click();
    await expect(page.getByRole("listbox")).toHaveCount(0);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);

    await page.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.getByRole("button", { name: "Enregistrer" })).toHaveCount(
      0,
    );

    await expect
      .poll(async () => {
        const tasks = (await people.a.get("/api/tasks?limit=1000")).json<
          Task[]
        >();
        return tasks.find((task) => task.text === text)?.due_date ?? null;
      })
      .not.toBeNull();
    const tasks = (await people.a.get("/api/tasks?limit=1000")).json<Task[]>();
    const hoursAhead =
      (Date.parse(tasks.find((task) => task.text === text)!.due_date!) -
        Date.now()) /
      3_600_000;
    expect(hoursAhead).toBeGreaterThan(22);
    expect(hoursAhead).toBeLessThan(26);
    await ctx.close();
  });
}
