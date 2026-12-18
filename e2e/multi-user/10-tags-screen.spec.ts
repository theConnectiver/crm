import {
  expect,
  test,
  type Browser,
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
import {
  PHONE_MAX_WIDTH,
  UI_WIDTHS,
  smallTargets,
} from "../support/uiProbe.ts";

// The Étiquettes screen (UX-Tags), through the page signed in as the
// super-admin: a tag is created, renamed, recoloured and deleted, and the
// screen loads clean at 1440 and 390 px. That a tag put on a contact shows in
// the record and filters the list is proven in the component tests of tags/
// (this stack's Stalwart fixture has no address book to write a contact to).

test.describe.configure({ mode: "serial" });

type Tag = { id: number; name: string; color: string };

const people = actors();

async function rootContext(
  browser: Browser,
  viewport: { width: number; height: number },
  touch = false,
) {
  const [name, ...value] = sessionCookies().root.split("=");
  const ctx = await browser.newContext({
    viewport,
    isMobile: touch,
    hasTouch: touch,
    locale: "fr-FR",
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

const tagNamed = async (name: string) =>
  (await people.root.get("/api/tags"))
    .json<Tag[]>()
    .find((tag) => tag.name === name);

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`the tags screen loads cleanly at ${viewport.width} px`, async ({
    browser,
  }) => {
    const ctx = await rootContext(browser, viewport);
    const view = await ctx.newPage();
    const problems = watchLoad(view);

    await view.goto("/#/tags");
    await expect(
      view.getByRole("heading", { name: "Étiquettes", level: 1 }),
    ).toBeVisible();
    await expect(
      view.getByRole("button", { name: "Nouvelle étiquette" }),
    ).toBeVisible();
    await view.waitForLoadState("networkidle");

    expect(problems).toEqual({
      consoleErrors: [],
      pageErrors: [],
      cspViolations: [],
      badResponses: [],
    });
    const overflow = await view.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await ctx.close();
  });
}

test("a tag is created, renamed, recoloured, then deleted", async ({
  browser,
}) => {
  const ctx = await rootContext(browser, { width: 1440, height: 900 });
  const page = await ctx.newPage();
  const name = unique("Étiquette tags-screen");
  await page.goto("/#/tags");

  await page.getByRole("button", { name: "Nouvelle étiquette" }).click();
  await page.getByLabel("Nom de l'étiquette").fill(name);
  await page.getByRole("button", { name: "Couleur 2", exact: true }).click();
  await page.getByRole("button", { name: "Enregistrer" }).click();
  // The dialog's live preview repeats the name: wait for it to close.
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText(name, { exact: true })).toBeVisible();
  const created = (await tagNamed(name))!;
  expect(created).toBeDefined();

  await page
    .getByRole("button", { name: `Modifier l'étiquette ${name}` })
    .click();
  await page.getByLabel("Nom de l'étiquette").fill(`${name} bis`);
  await page.getByRole("button", { name: "Couleur 9", exact: true }).click();
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText(`${name} bis`, { exact: true })).toBeVisible();
  await expect
    .poll(async () => (await tagNamed(`${name} bis`))?.id)
    .toBe(created.id);
  expect((await tagNamed(`${name} bis`))!.color).not.toBe(created.color);

  await page
    .getByRole("button", { name: `Supprimer l'étiquette ${name} bis` })
    .click();
  // Deleting asks first (0403a166): confirm in the dialog.
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Supprimer", exact: true })
    .click();
  await expect(page.getByText(`${name} bis`, { exact: true })).toHaveCount(0);
  // the deletion is undoable: the request leaves when the notice closes
  await expect
    .poll(async () => tagNamed(`${name} bis`), { timeout: 20_000 })
    .toBeUndefined();
  await ctx.close();
});

const contactCount = async (tagId: number) => {
  const answer = await people.root.get(
    `/api/contacts_summary?tags@cs=${encodeURIComponent(`{${tagId}}`)}&limit=1`,
  );
  expect(answer.status).toBe(200);
  return Number(answer.headers.get("content-range")?.split("/")[1]);
};

test("a tag row shows its chip, the contact count of the API and a link to the filtered contacts", async ({
  browser,
}) => {
  const ctx = await rootContext(browser, { width: 1440, height: 900 });
  const page = await ctx.newPage();
  const name = unique("Étiquette tags-screen");
  const made = await people.root.post("/api/tags", {
    name,
    color: "#bcd4e6",
  });
  expect(made.status).toBeLessThan(300);
  const tag = (await tagNamed(name))!;
  const count = await contactCount(tag.id);

  await page.goto("/#/tags");
  const row = page.getByRole("listitem").filter({ hasText: name });
  await expect(row.locator('[data-slot="tag-label"]')).toHaveCSS(
    "background-color",
    "rgb(188, 212, 230)",
  );
  const link = row.getByRole("link");
  await expect(link).toHaveText(`${count} contact${count > 1 ? "s" : ""}`);

  await link.click();
  await expect
    .poll(() => decodeURIComponent(page.url()))
    .toContain("/contacts?filter=");
  expect(decodeURIComponent(page.url())).toContain("tags@cs");

  await people.root.delete(`/api/tags/${tag.id}`);
  await ctx.close();
});

test("the tag form previews the chip live, in French", async ({ browser }) => {
  const ctx = await rootContext(browser, { width: 1440, height: 900 });
  const page = await ctx.newPage();
  await page.goto("/#/tags");

  await page.getByRole("button", { name: "Nouvelle étiquette" }).click();
  const preview = page.locator(
    '[data-slot="tag-preview"] [data-slot="tag-label"]',
  );
  await expect(preview).toHaveText("Votre étiquette");

  await page.getByLabel("Nom de l'étiquette").fill("Prospect chaud");
  await expect(preview).toHaveText("Prospect chaud");

  await page.getByRole("button", { name: "Couleur 4", exact: true }).click();
  await expect(preview).toHaveCSS("background-color", "rgb(250, 210, 225)");

  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
  await ctx.close();
});

for (const size of UI_WIDTHS) {
  test(`the tags page has no small target and no overflow at ${size.width} px`, async ({
    browser,
  }) => {
    const phone = size.width <= PHONE_MAX_WIDTH;
    const ctx = await rootContext(browser, size, phone);
    const page = await ctx.newPage();
    const name = `${unique("Étiquette tags-screen")} au nom très long pour vérifier la troncature`;
    const made = await people.root.post("/api/tags", {
      name,
      color: "#99c1de",
    });
    expect(made.status).toBeLessThan(300);

    await page.goto("/#/tags");
    await expect(
      page.getByRole("heading", { name: "Étiquettes", level: 1 }),
    ).toBeVisible();
    await expect(
      page.getByRole("listitem").filter({ hasText: name }).getByRole("link"),
    ).toBeVisible();

    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    if (phone) {
      expect(await smallTargets(page)).toEqual([]);
    }

    const tag = await tagNamed(name);
    if (tag) await people.root.delete(`/api/tags/${tag.id}`);
    await ctx.close();
  });
}
