import { expect, test, type Page } from "@playwright/test";
import {
  baseUrl,
  fixtureUrl,
  freshAddress,
  sessionCookies,
} from "./support.ts";

// The mail sidebar lists every mailbox the signed-in user may open, each with
// its folders, above a unified inbox. Every mailbox already lists an (empty)
// Archives folder, and archiving a message makes it appear there. A mailbox
// whose folders cannot be listed shows "Boîte indisponible" with a retry,
// while the others stay usable.

// alice@cosmohpi.com ("d") is healthy in the fixture; the tests that cover the
// unavailable state break it for their own duration only.
const setBroken = (broken: boolean) =>
  fetch(
    `${fixtureUrl}/__fixture/${broken ? "break" : "heal"}-mail-account?account=d`,
    { method: "POST" },
  );

test.afterEach(() => setBroken(false));

async function openMail(page: Page, width: number, height: number) {
  const [name, ...value] = sessionCookies().root.split("=");
  const ctx = await page
    .context()
    .browser()!
    .newContext({
      viewport: { width, height },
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
  const mail = await ctx.newPage();
  await mail.goto("/#/mail");
  return { ctx, mail };
}

test("two mailboxes show their folders, the unified inbox opens a message, and an archived message lands in Archives", async ({
  page,
}) => {
  await setBroken(true);
  const { ctx, mail } = await openMail(page, 1440, 900);
  const nav = mail.getByRole("navigation", { name: "Boîtes et dossiers" });

  const sections = nav.getByRole("button", { name: /^Replier la boîte / });
  await expect(sections.nth(1)).toBeVisible();
  // Every mailbox shows its Réception folder except the empty-account one
  // (no folders at all) and the unavailable one (its folders cannot be listed).
  await expect(nav.getByText("Boîte indisponible")).toHaveCount(1);
  await expect(nav.getByRole("button", { name: /^Réception/ })).toHaveCount(
    (await sections.count()) - 2,
  );

  // Actualiser refetches the list (new fixture mail appears after a click).
  await mail.getByRole("button", { name: "Actualiser la boîte" }).click();
  await expect(
    mail.getByRole("button", { name: "Actualiser la boîte" }),
  ).toBeEnabled();

  await nav
    .getByRole("button", { name: /Toutes les boîtes de réception/ })
    .click();
  await expect(
    mail.getByRole("heading", { name: "Toutes les boîtes de réception" }),
  ).toBeVisible();

  const subject = mail
    .getByRole("list", { name: "Messages" })
    .getByRole("button")
    .first();
  const title = (await subject.textContent())!.trim();
  await subject.click();
  const reader = mail.getByRole("region", { name: "Détail du message" });
  await expect(reader).toBeVisible();
  // The address names the account only when it is not the signed-in one
  // (root); read it while the message is open, since closing it clears the URL.
  await expect(mail).toHaveURL(/[?&]message=/);
  const named = new URLSearchParams(mail.url().split("?")[1] ?? "").get(
    "account",
  );

  // The message came from the unified inbox: its address names the owning
  // account, whose section is the one whose Archives folder must hold it.
  const email = await mail.evaluate(async (id) => {
    const res = await fetch("/api/mail/accounts");
    const all = (await res.json()) as { accountId: string; email: string }[];
    const found = id
      ? all.find((a) => a.accountId === id)
      : all.find((a) => a.email === "root@example.test");
    return found?.email ?? "";
  }, named);
  expect(email).not.toBe("");
  const section = nav.locator("section").filter({
    has: mail.getByRole("button", { name: `Replier la boîte ${email}` }),
  });

  // Archives is listed, and empty, before the first archive.
  await section.getByRole("button", { name: /^Archives/ }).click();
  await expect(mail.getByRole("heading", { name: /Archives/ })).toBeVisible();
  await expect(
    mail.getByRole("list", { name: "Messages" }).getByRole("button"),
  ).toHaveCount(0);

  // Back to the unified inbox, open the same message and archive it.
  await nav
    .getByRole("button", { name: /Toutes les boîtes de réception/ })
    .click();
  await mail
    .getByRole("list", { name: "Messages" })
    .getByRole("button", { name: title })
    .first()
    .click();
  await expect(reader).toBeVisible();
  await reader.getByRole("button", { name: "Archiver" }).first().click();
  await expect(reader).toBeHidden();

  await section.getByRole("button", { name: /^Archives/ }).click();
  await expect(mail.getByRole("button", { name: title }).first()).toBeVisible();

  // The sidebar also shows a custom folder and unread counters.
  await expect(nav.getByRole("button", { name: /^Dossiers/ })).toBeVisible();
  await expect(
    nav.getByRole("button", { name: /\d+ non lus? sur \d+/ }).first(),
  ).toBeVisible();
  await ctx.close();
});

test("a mailbox whose folders cannot be listed shows Boîte indisponible, the others stay usable, and one retry click sends one request", async ({
  page,
}) => {
  await setBroken(true);
  const { ctx, mail } = await openMail(page, 1440, 900);
  const nav = mail.getByRole("navigation", { name: "Boîtes et dossiers" });
  const folderRequests: string[] = [];
  mail.on("request", (req) => {
    if (/\/api\/mail\/accounts\/[^/]+\/mailboxes$/.test(req.url()))
      folderRequests.push(req.url());
  });

  await expect(nav.getByText("Boîte indisponible")).toHaveCount(1);
  const broken = nav.locator("section").filter({
    has: mail.getByRole("button", { name: /alice@cosmohpi\.com$/ }),
  });
  await expect(broken.getByText("Boîte indisponible")).toBeVisible();
  // The other mailboxes still show their folders and open.
  await expect(
    nav.getByRole("button", { name: /^Réception/ }).first(),
  ).toBeVisible();
  await nav
    .getByRole("button", { name: /Toutes les boîtes de réception/ })
    .click();
  await expect(
    mail.getByRole("list", { name: "Messages" }).getByRole("button").first(),
  ).toBeVisible();

  // No request storm: once the page has settled, nothing is retried by itself.
  await mail.waitForLoadState("networkidle");
  const before = folderRequests.length;
  await expect
    .poll(
      async () => {
        const first = folderRequests.length;
        await mail.waitForLoadState("networkidle");
        return folderRequests.length - first;
      },
      { timeout: 5_000 },
    )
    .toBe(0);
  expect(folderRequests.length).toBe(before);
  const retry = broken.getByRole("button", { name: "Réessayer" });
  const retried = mail.waitForRequest((req) =>
    /\/api\/mail\/accounts\/[^/]+\/mailboxes$/.test(req.url()),
  );
  await retry.click();
  await retried;
  await expect(broken.getByText("Boîte indisponible")).toBeVisible();
  await expect.poll(() => folderRequests.length).toBe(before + 1);
  await ctx.close();
});

test("on a phone the mailboxes and folders open from the drawer, with no sideways scroll", async ({
  page,
}) => {
  const { ctx, mail } = await openMail(page, 390, 844);
  await mail.getByRole("button", { name: /Boîtes et dossiers/ }).click();
  const drawer = mail.getByRole("dialog", { name: "Boîtes et dossiers" });
  await expect(
    drawer.getByRole("button", { name: /Toutes les boîtes de réception/ }),
  ).toBeVisible();
  const row = await drawer
    .getByRole("button", { name: /^Réception/ })
    .first()
    .boundingBox();
  expect(row!.height).toBeGreaterThanOrEqual(44);
  await drawer
    .getByRole("button", { name: /Toutes les boîtes de réception/ })
    .click();
  const overflow = await mail.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth,
  );
  expect(overflow).toBe(true);
  await ctx.close();
});

test("a mailbox without any folder shows a quiet state while the others keep working", async ({
  page,
}) => {
  const errors: string[] = [];
  const { ctx, mail } = await openMail(page, 1440, 900);
  mail.on("console", (m) => {
    if (m.type() === "error" && !/status of (40[34])/.test(m.text()))
      errors.push(m.text());
  });
  const nav = mail.getByRole("navigation", { name: "Boîtes et dossiers" });
  await expect(nav.getByText("Aucun dossier")).toBeVisible();
  await expect(
    nav.getByRole("button", { name: /^Réception/ }).first(),
  ).toBeVisible();
  expect(errors).toEqual([]);
  await ctx.close();
});
