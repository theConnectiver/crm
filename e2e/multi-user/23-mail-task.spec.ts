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
} from "./support.ts";

// INT-9 (I5): one icon in the mail reader creates a task from the mail (text =
// subject, owner = the user, contact = the sender, created first when missing)
// and stores a link between the mail and the task. "Annuler" removes the task,
// the link and the contact this action made. At 360, 390, 430 and 1440 px, the
// icon is 44 px on a phone and the screens speak French only.

const root = actors().root;
const ACCOUNT = "acc-root";
const MESSAGE = "root-m1";
const ICON = "Créer une tâche à partir du courrier";
const viewports = [
  { width: 360, height: 780 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
  { width: 1440, height: 900 },
];

async function sessionContext(
  browser: Browser,
  viewport: { width: number; height: number },
): Promise<BrowserContext> {
  const [name, ...value] = sessionCookies().root.split("=");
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

/** The fixture message has no sender: give it one, keep everything else real. */
async function withSender(
  page: Page,
  subject: string | (() => string),
  email: string,
) {
  await page.route("**/messages/*/render*", (route) =>
    route.fulfill({
      contentType: "text/html; charset=utf-8",
      headers: { "content-security-policy": "default-src 'none'" },
      body: "<!doctype html><body><p>Bonjour</p></body>",
    }),
  );
  await page.route(/\/messages\/[^/]+\/content/, async (route) => {
    const real = await route.fetch();
    const body = (await real.json()) as Record<string, unknown>;
    await route.fulfill({
      response: real,
      json: {
        ...body,
        subject: typeof subject === "function" ? subject() : subject,
        from: [{ name: "Zoé Martin", email }],
      },
    });
  });
}

const links = async () =>
  root
    .get(`/api/mail/accounts/${ACCOUNT}/messages/${MESSAGE}/links`)
    .then(
      (a) => a.json<{ links: { id: number; entity_id: number }[] }>().links,
    );

const tasksNamed = async (text: string) =>
  (
    await root
      .get("/api/tasks?limit=1000")
      .then((a) => a.json<{ id: number; text: string }[]>())
  ).filter((t) => t.text === text);

// Each test leaves nothing behind, even when it fails halfway.
const made: string[] = [];
test.afterEach(async () => {
  for (const subject of made.splice(0)) {
    for (const task of await tasksNamed(subject)) {
      await root.delete(`/api/tasks/${task.id}`);
    }
  }
  for (const link of await links()) {
    await root.delete(`/api/mail/accounts/${ACCOUNT}/links/${link.id}`);
  }
});

for (const viewport of viewports) {
  test(`creates a task and a link from a mail, then undoes a second one, at ${viewport.width} px`, async ({
    browser,
  }) => {
    const subject = unique("Devis courrier");
    made.push(subject);
    const email =
      `${unique("zoe mail-task").replace(/\s+/g, "-")}@example.test`.toLowerCase();
    const ctx = await sessionContext(browser, viewport);
    const page = await ctx.newPage();
    await withSender(page, subject, email);
    await page.goto("/#/mail");
    await page.getByRole("button", { name: "Private to root" }).click();
    const icon = page.getByRole("button", { name: ICON });
    await expect(icon).toBeVisible();
    if (viewport.width < 760) {
      const box = (await icon.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    const before = (await links()).length;

    await icon.click();
    await expect(
      page.getByText("Tâche créée à partir du courrier"),
    ).toBeVisible();

    await expect.poll(async () => (await links()).length).toBe(before + 1);
    expect(await tasksNamed(subject)).toHaveLength(1);
    await page.goto("/#/tasks");
    await expect(page.getByText("Plus tard")).toBeVisible();
    await expect(page.getByText(subject).first()).toBeVisible();

    await page.goto("/#/mail");
    await page.getByRole("button", { name: "Private to root" }).click();
    await page.getByRole("button", { name: ICON }).click();
    await expect.poll(async () => (await links()).length).toBe(before + 2);
    // The older toast's Annuler is not covered by the newer toast (no click).
    await page
      .getByRole("button", { name: "Annuler", exact: true })
      .last()
      .click({ trial: true });
    // Sonner lists the newest toast first; the older toast stays clickable too.
    await page
      .getByRole("button", { name: "Annuler", exact: true })
      .first()
      .click();

    await expect.poll(async () => (await links()).length).toBe(before + 1);
    await expect.poll(async () => (await tasksNamed(subject)).length).toBe(1);
    expect(await page.locator("body").innerText()).not.toMatch(
      /Create a task|Undo/,
    );

    await ctx.close();
  });
}

// Two tasks from the same sender share the contact the first one made: undoing
// either toast removes only its own task, its own link, and never the contact
// (and so never the other task, which cascades from it).
for (const viewport of viewports) {
  for (const undone of ["older", "newer"] as const) {
    test(`undoing the ${undone} task keeps the other one and its link, at ${viewport.width} px`, async ({
      browser,
    }) => {
      const older = unique("Devis ancien");
      const newer = unique("Devis recent");
      made.push(older, newer);
      let subject = older;
      const email =
        `${unique("zoe mail-task").replace(/\s+/g, "-")}@example.test`.toLowerCase();
      const ctx = await sessionContext(browser, viewport);
      const page = await ctx.newPage();
      await withSender(page, () => subject, email);
      await page.goto("/#/mail");
      await page.getByRole("button", { name: "Private to root" }).click();
      const before = (await links()).length;

      await page.getByRole("button", { name: ICON }).click();
      await expect.poll(async () => (await links()).length).toBe(before + 1);
      subject = newer;
      // Open the mail again so the reader fetches the second subject.
      await page.goto("/#/mail");
      await page.getByRole("button", { name: "Private to root" }).click();
      await page.getByRole("button", { name: ICON }).click();
      await expect.poll(async () => (await links()).length).toBe(before + 2);
      const olderTask = (await tasksNamed(older))[0]!;
      const newerTask = (await tasksNamed(newer))[0]!;
      expect(olderTask.id).not.toBe(newerTask.id);

      // Sonner lists the newest toast first.
      const undo = page.getByRole("button", { name: "Annuler", exact: true });
      await (undone === "older" ? undo.last() : undo.first()).click();

      const [gone, kept] =
        undone === "older" ? [olderTask, newerTask] : [newerTask, olderTask];
      const [goneText, keptText] =
        undone === "older" ? [older, newer] : [newer, older];
      await expect
        .poll(async () => (await tasksNamed(goneText)).length)
        .toBe(0);
      expect((await tasksNamed(keptText)).map((t) => t.id)).toEqual([kept.id]);
      const entityIds = (await links()).map((l) => l.entity_id);
      expect(entityIds).toContain(kept.id);
      expect(entityIds).not.toContain(gone.id);

      await ctx.close();
    });
  }
}
