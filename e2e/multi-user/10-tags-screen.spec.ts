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
) {
  const [name, ...value] = sessionCookies().root.split("=");
  const ctx = await browser.newContext({
    viewport,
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
  const name = unique("Étiquette");
  await page.goto("/#/tags");

  await page.getByRole("button", { name: "Nouvelle étiquette" }).click();
  await page.getByLabel("Nom de l'étiquette").fill(name);
  await page.getByRole("button", { name: "Couleur 2" }).click();
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText(name, { exact: true })).toBeVisible();
  const created = (await tagNamed(name))!;
  expect(created).toBeDefined();

  await page
    .getByRole("button", { name: `Modifier l'étiquette ${name}` })
    .click();
  await page.getByLabel("Nom de l'étiquette").fill(`${name} bis`);
  await page.getByRole("button", { name: "Couleur 9" }).click();
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText(`${name} bis`, { exact: true })).toBeVisible();
  await expect
    .poll(async () => (await tagNamed(`${name} bis`))?.id)
    .toBe(created.id);
  expect((await tagNamed(`${name} bis`))!.color).not.toBe(created.color);

  await page
    .getByRole("button", { name: `Supprimer l'étiquette ${name} bis` })
    .click();
  await expect(page.getByText(`${name} bis`, { exact: true })).toHaveCount(0);
  // the deletion is undoable: the request leaves when the notice closes
  await expect
    .poll(async () => tagNamed(`${name} bis`), { timeout: 20_000 })
    .toBeUndefined();
  await ctx.close();
});
