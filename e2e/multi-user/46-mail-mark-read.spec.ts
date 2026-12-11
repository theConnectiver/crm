import { expect, test, type Browser } from "@playwright/test";
import { actors, baseUrl, freshAddress, sessionCookies } from "./support.ts";

// MAIL-R1: opening an unread message reads it, with no click on "Lu". The
// unread count of the folder goes down and stays down after a reload.

const root = actors().root;
const ACCOUNT = "acc-root";
const MESSAGE = "root-m1";
const SUBJECT = "Private to root";

const setRead = (action: "markRead" | "markUnread") =>
  root.post(`/api/mail/accounts/${ACCOUNT}/messages/actions`, {
    ids: [MESSAGE],
    action,
  });

async function start(browser: Browser) {
  const [name, ...value] = sessionCookies().root.split("=");
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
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
  return { ctx, page: await ctx.newPage() };
}

test.beforeEach(async () => {
  await setRead("markUnread");
});
test.afterEach(async () => {
  await setRead("markUnread");
});

test("opening an unread message lowers the unread count and survives a reload", async ({
  browser,
}) => {
  const { ctx, page } = await start(browser);
  await page.goto("/#/mail");
  await expect(page.getByText("1 message, 1 non lu")).toBeVisible();

  await page.getByRole("checkbox", { name: new RegExp(SUBJECT) }).waitFor();
  await page.getByRole("button", { name: SUBJECT, exact: true }).click();

  await expect(page.getByRole("heading", { name: SUBJECT })).toBeVisible();
  await expect(page.getByText("1 message, 0 non lu")).toBeVisible();

  await page.reload();
  await expect(page.getByText("1 message, 0 non lu")).toBeVisible();
  await ctx.close();
});
