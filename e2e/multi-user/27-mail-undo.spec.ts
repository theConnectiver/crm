import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { actors, baseUrl, freshAddress, sessionCookies } from "./support.ts";

// UI-10: archive, delete and move happen at once and a toast offers "Annuler",
// which puts the message back in the Inbox with its count. A permanent delete
// from the Trash is held back: "Annuler" keeps the message. At 390 and 1440 px.

const root = actors().root;
const ACCOUNT = "acc-root";
const MESSAGE = "root-m1";
const SUBJECT = "Private to root";
const viewports = [
  { width: 390, height: 844 },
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

/** Opens a folder of the signed-in mailbox (the folders fold on a phone). */
async function openFolder(page: Page, name: RegExp, phone: boolean) {
  const toggle = page.getByRole("button", { name: /^Boîtes et dossiers/ });
  if (phone) await toggle.click();
  await page.getByRole("button", { name }).first().click();
}

const select = (page: Page) =>
  page.getByRole("checkbox", { name: new RegExp(SUBJECT) });
const undo = (page: Page) =>
  page.getByRole("button", { name: "Annuler", exact: true });

// Whatever a test did, the shared message goes back to the Inbox.
test.afterEach(async () => {
  await root.post(`/api/mail/accounts/${ACCOUNT}/messages/actions`, {
    ids: [MESSAGE],
    action: "move",
    mailboxId: "root-inbox",
  });
});

for (const viewport of viewports) {
  const phone = viewport.width < 760;
  const at = `at ${viewport.width} px`;

  async function start(browser: Browser, { clock = false } = {}) {
    const ctx = await sessionContext(browser, viewport);
    const page = await ctx.newPage();
    // The clock must be installed before the first navigation to be controlled.
    if (clock) await page.clock.install();
    await page.goto("/#/mail");
    await expect(select(page)).toBeVisible();
    await expect(page.getByText(/^1 message,/)).toBeVisible();
    return { ctx, page };
  }

  const gone = async (page: Page) => {
    await expect(select(page)).toHaveCount(0);
    await expect(page.getByText(/^0 message/)).toBeVisible();
  };
  const back = async (page: Page) => {
    await expect(select(page)).toBeVisible();
    await expect(page.getByText(/^1 message,/)).toBeVisible();
  };

  test(`archive then Annuler puts the message back in the Inbox ${at}`, async ({
    browser,
  }) => {
    const { ctx, page } = await start(browser);
    await select(page).click();
    await page.getByRole("button", { name: "Archiver", exact: true }).click();
    await expect(page.getByText("1 message archivé")).toBeVisible();
    await gone(page);

    await undo(page).click();
    await back(page);
    await ctx.close();
  });

  test(`delete then Annuler puts the message back from the Trash ${at}`, async ({
    browser,
  }) => {
    const { ctx, page } = await start(browser);
    await select(page).click();
    await page.getByRole("button", { name: "Supprimer", exact: true }).click();
    await expect(page.getByText("1 message supprimé")).toBeVisible();
    await gone(page);

    await undo(page).click();
    await back(page);
    await ctx.close();
  });

  test(`move then Annuler puts the message back in the Inbox ${at}`, async ({
    browser,
  }) => {
    const { ctx, page } = await start(browser);
    await select(page).click();
    await page
      .getByRole("combobox", { name: "Déplacer" })
      .selectOption({ label: "Invitations" });
    await expect(page.getByText("1 message déplacé")).toBeVisible();
    await gone(page);

    await undo(page).click();
    await back(page);
    await ctx.close();
  });

  test(`permanent delete from the Trash then Annuler keeps the message ${at}`, async ({
    browser,
  }) => {
    const { ctx, page } = await start(browser, { clock: true });
    await root.post(`/api/mail/accounts/${ACCOUNT}/messages/actions`, {
      ids: [MESSAGE],
      action: "trash",
    });
    await page.reload();
    await openFolder(page, /^Corbeille/, phone);
    await expect(select(page)).toBeVisible();

    await select(page).click();
    await page
      .getByRole("button", { name: "Supprimer définitivement" })
      .click();
    await expect(
      page.getByText("1 message supprimé définitivement"),
    ).toBeVisible();
    await expect(select(page)).toHaveCount(0);

    await undo(page).click();
    await expect(select(page)).toBeVisible();
    // Run the clock past UNDO_DELAY_MS (6 s): the cancelled timer must not
    // send the DELETE, so the message is still in the Trash after a reload.
    await page.clock.fastForward(7000);
    await page.reload();
    await openFolder(page, /^Corbeille/, phone);
    await expect(select(page)).toBeVisible();
    await ctx.close();
  });
}
