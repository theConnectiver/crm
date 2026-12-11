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

// From three mailboxes up only the active one starts open: open the others.
async function expandAll(mail: Page) {
  const nav = mail.getByRole("navigation", { name: "Boîtes et dossiers" });
  const folded = nav.getByRole("button", { name: /^Déplier la boîte / });
  await expect(
    nav.getByRole("button", { name: /^(Replier|Déplier) la boîte / }).first(),
  ).toBeVisible();
  while ((await folded.count()) > 0) await folded.first().click();
}

test("two mailboxes show their folders, the unified inbox opens a message, and an archived message lands in Archives", async ({
  page,
}) => {
  await setBroken(true);
  const { ctx, mail } = await openMail(page, 1440, 900);
  const nav = mail.getByRole("navigation", { name: "Boîtes et dossiers" });
  await expandAll(mail);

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
    nav.getByRole("button", { name: /\d+ non lus?$/ }).first(),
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

  await expandAll(mail);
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
  const before = folderRequests.length;
  await expect
    .poll(() => folderRequests.length, {
      intervals: [250, 250, 500, 500, 500],
      timeout: 2500,
    })
    .toBe(before);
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
  await expandAll(mail);
  await expect(nav.getByText("Aucun dossier")).toBeVisible();
  await expect(
    nav.getByRole("button", { name: /^Réception/ }).first(),
  ).toBeVisible();
  expect(errors).toEqual([]);
  await ctx.close();
});

test("at 1440 px dragging a splitter widens the list, the width survives a reload, a double click resets it, and a phone has no splitter", async ({
  page,
}) => {
  const { ctx, mail } = await openMail(page, 1440, 900);
  const list = mail.getByRole("region", { name: "Messages" });
  const splitter = mail.getByRole("separator", {
    name: "Redimensionner la liste des messages",
  });
  await expect(splitter).toBeVisible();
  const width = async () => (await list.boundingBox())!.width;
  const before = await width();

  const box = (await splitter.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await mail.mouse.move(x, y);
  await mail.mouse.down();
  await mail.mouse.move(x + 120, y, { steps: 6 });
  await mail.mouse.up();
  await expect.poll(width).toBeGreaterThan(before + 80);
  const dragged = await width();

  await mail.reload();
  await expect(splitter).toBeVisible();
  await expect.poll(width).toBeCloseTo(dragged, -1);

  await splitter.dblclick();
  await expect.poll(width).toBeCloseTo(before, -1);

  // Review screenshots, only when asked (E2E_SHOTS=<dir>).
  if (process.env.E2E_SHOTS) {
    await mail
      .getByRole("list", { name: "Messages" })
      .getByRole("button")
      .first()
      .click();
    await expect(
      mail.getByRole("region", { name: "Détail du message" }),
    ).toBeVisible();
    for (const scheme of ["light", "dark"] as const) {
      await mail.evaluate((mode) => {
        document.documentElement.classList.remove("light", "dark");
        document.documentElement.classList.add(mode);
      }, scheme);
      await mail.screenshot({
        animations: "disabled",
        path: `${process.env.E2E_SHOTS}/mail-1440-${scheme}.png`,
      });
    }
  }

  // The folder pane folds to an icon rail with its toggle and comes back.
  const nav = mail.getByRole("navigation", { name: "Boîtes et dossiers" });
  const rail = mail.getByRole("navigation", {
    name: "Raccourcis des dossiers",
  });
  const toggle = mail.getByRole("button", { name: /^Boîtes et dossiers :/ });
  await toggle.click();
  await expect(nav).toHaveCount(0);
  await expect(
    rail.getByRole("button", { name: "Réception", exact: true }),
  ).toBeVisible();
  await toggle.click();
  await expect(rail).toHaveCount(0);
  await expect(nav).toBeVisible();
  await ctx.close();

  const phone = await openMail(page, 390, 844);
  await expect(
    phone.mail
      .getByRole("list", { name: "Messages" })
      .getByRole("button")
      .first(),
  ).toBeVisible();
  await expect(phone.mail.getByRole("separator")).toHaveCount(0);
  await phone.ctx.close();
});

// Widths are fitted to the live container: saved on a wide screen they still
// leave the reader whole on a narrow one, and they come back when it grows.
const READER_MIN = 440;

async function dragSplitter(mail: Page, name: string, dx: number) {
  const box = (await mail.getByRole("separator", { name }).boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await mail.mouse.move(x, y);
  await mail.mouse.down();
  await mail.mouse.move(x + dx, y, { steps: 6 });
  await mail.mouse.up();
}

test("widths saved at 2000 px persist, respect their bounds, and leave the reader whole at 1024 px", async ({
  page,
}) => {
  const { ctx, mail } = await openMail(page, 2000, 1000);
  const list = mail.getByRole("region", { name: "Messages" });
  const foldersWidth = async () =>
    Number(
      await mail
        .getByRole("separator", {
          name: "Redimensionner le volet des dossiers",
        })
        .getAttribute("aria-valuenow"),
    );
  const listWidth = async () => (await list.boundingBox())!.width;
  await expect(list).toBeVisible();

  // Far past the limits: the panes stop at their maxima (360 and 640 px).
  await dragSplitter(mail, "Redimensionner le volet des dossiers", 600);
  await dragSplitter(mail, "Redimensionner la liste des messages", 900);
  await expect.poll(foldersWidth).toBeCloseTo(360, -1);
  await expect.poll(listWidth).toBeCloseTo(640, -1);
  const saved = { folders: await foldersWidth(), list: await listWidth() };

  // The same widths come back after a reload, and the layout spans the screen.
  await mail.reload();
  await expect(list).toBeVisible();
  await expect.poll(listWidth).toBeCloseTo(saved.list, -1);
  await expect.poll(foldersWidth).toBeCloseTo(saved.folders, -1);

  if (process.env.E2E_SHOTS) {
    for (const scheme of ["light", "dark"] as const) {
      await mail.evaluate((mode) => {
        document.documentElement.classList.remove("light", "dark");
        document.documentElement.classList.add(mode);
      }, scheme);
      await mail.screenshot({
        animations: "disabled",
        path: `${process.env.E2E_SHOTS}/mail-2000-${scheme}.png`,
      });
    }
  }

  // Shrinking the window to 1024 px keeps the reader whole, live and on reload.
  await mail
    .getByRole("list", { name: "Messages" })
    .getByRole("button")
    .first()
    .click();
  const reader = mail.getByRole("region", { name: "Détail du message" });
  await expect(reader).toBeVisible();
  // At 2000 px the reader reaches the right edge: the layout uses the width.
  const wide = (await reader.boundingBox())!;
  expect(wide.x + wide.width).toBeGreaterThan(1900);
  await mail.setViewportSize({ width: 1024, height: 900 });
  await expect
    .poll(async () => (await reader.boundingBox())!.width)
    .toBeGreaterThanOrEqual(READER_MIN - 1);
  await mail.reload();
  await expect(reader).toBeVisible();
  const readerBox = (await reader.boundingBox())!;
  expect(readerBox.width).toBeGreaterThanOrEqual(READER_MIN - 1);
  expect(readerBox.x + readerBox.width).toBeLessThanOrEqual(1024 + 1);
  if (process.env.E2E_SHOTS) {
    await mail.screenshot({
      animations: "disabled",
      path: `${process.env.E2E_SHOTS}/mail-1024-light.png`,
    });
  }

  // Back at 2000 px the saved preference returns.
  await mail.setViewportSize({ width: 2000, height: 1000 });
  await expect.poll(listWidth).toBeCloseTo(saved.list, -1);
  await ctx.close();
});
