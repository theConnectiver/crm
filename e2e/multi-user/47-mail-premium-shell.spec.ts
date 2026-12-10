import { expect, test, type Page } from "@playwright/test";
import { baseUrl, freshAddress, sessionCookies } from "./support.ts";

// The mail sidebar lists every mailbox the signed-in user may open, each with
// its folders, above a unified inbox. Archiving a message makes it appear in
// the Archives folder of its mailbox, which is created by the first archive.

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
  const { ctx, mail } = await openMail(page, 1440, 900);
  const nav = mail.getByRole("navigation", { name: "Boîtes et dossiers" });

  const sections = nav.getByRole("button", { name: /^Replier la boîte / });
  await expect(sections.nth(1)).toBeVisible();
  // Every mailbox shows its Réception folder except the one without any.
  await expect(nav.getByRole("button", { name: /^Réception/ })).toHaveCount(
    (await sections.count()) - 1,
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
  // Read the owning account while the message is open (closing it clears the URL).
  const owner = new URLSearchParams(mail.url().split("?")[1] ?? "").get(
    "account",
  );
  expect(owner).not.toBeNull();

  await reader.getByRole("button", { name: "Archiver" }).first().click();
  await expect(reader).toBeHidden();

  // The message came from the unified inbox: its address names the owning
  // account, whose section is the one whose Archives folder must hold it.
  const email = await mail.evaluate(async (id) => {
    const res = await fetch("/api/mail/accounts");
    const all = (await res.json()) as { accountId: string; email: string }[];
    return all.find((a) => a.accountId === id)?.email ?? "";
  }, owner);
  expect(email).not.toBe("");
  const section = nav.locator("section").filter({
    has: mail.getByRole("button", { name: `Replier la boîte ${email}` }),
  });
  await section.getByRole("button", { name: /^Archives/ }).click();
  await expect(mail.getByRole("button", { name: title }).first()).toBeVisible();

  // The sidebar also shows a custom folder and unread counters.
  await expect(nav.getByRole("button", { name: /^Dossiers/ })).toBeVisible();
  await expect(
    nav.getByRole("button", { name: /\d+ non lus? sur \d+/ }).first(),
  ).toBeVisible();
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
