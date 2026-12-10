import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { baseUrl, freshAddress, sessionCookies, unique } from "./support.ts";
import { mainNav } from "./ui.ts";

// UI-42: the reader draws the subject first, the attachments as chips under the
// header (no scrolling at 390 px), the remote-image notice on one line, the
// add-contact icon in the header, and one line of icons for the actions: fixed
// above the tab bar on a phone, grouped at the top on a computer. The empty
// reading pane says what to do. At 360, 390 and 430 px, targets >= 44 px,
// French only.

const SUBJECT = "Devis du reader e2e";
const phones = [360, 390, 430];

async function sessionContext(
  browser: Browser,
  width: number,
  height: number,
): Promise<BrowserContext> {
  const [name, ...value] = sessionCookies().root.split("=");
  const ctx = await browser.newContext({
    viewport: { width, height },
    locale: "fr-FR",
    isMobile: width < 760,
    hasTouch: width < 760,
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

/** The fixture message gets a subject, an unknown sender, two blocked images and one attachment. */
async function withRichMessage(page: Page, email: string) {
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
        subject: SUBJECT,
        from: [{ name: "Zoé Martin", email }],
        remoteImages: 2,
        imagesShown: false,
        attachments: [
          {
            blobId: "e2e-blob-1",
            name: "devis.pdf",
            type: "application/pdf",
            size: 2048,
            inline: false,
          },
        ],
      },
    });
  });
}

const newEmail = () =>
  `${unique("zoe thread-reader").replace(/\s+/g, "-")}@example.test`.toLowerCase();

for (const width of phones) {
  test(`the reader keeps the chips, the notice and one fixed line of icons at ${width} px`, async ({
    browser,
  }) => {
    const ctx = await sessionContext(browser, width, 780);
    const page = await ctx.newPage();
    await withRichMessage(page, newEmail());
    await page.goto("/#/mail");
    await page.getByRole("button", { name: "Private to root" }).click();

    const reader = page.getByRole("region", { name: "Détail du message" });
    await expect(reader.getByRole("heading", { name: SUBJECT })).toBeVisible();

    // The chip is on the first screen, 44 px high, and names the file.
    const chip = reader.getByRole("link", { name: "Télécharger devis.pdf" });
    await expect(chip).toBeVisible();
    const chipBox = (await chip.boundingBox())!;
    expect(chipBox.height).toBeGreaterThanOrEqual(44);
    expect(chipBox.y).toBeGreaterThanOrEqual(0);
    expect(chipBox.y + chipBox.height).toBeLessThanOrEqual(780);
    expect(chipBox.x + chipBox.width).toBeLessThanOrEqual(width);

    // The remote-image notice is one line.
    const notice = reader.getByRole("status");
    await expect(notice).toContainText("2 images distantes bloquées.");
    expect((await notice.boundingBox())!.height).toBeLessThanOrEqual(48);

    // The add-contact icon sits in the header, with the task and note icons.
    const header = reader.locator("article > header");
    for (const name of [
      "Ajouter Zoé Martin aux contacts",
      "Créer une tâche à partir du courrier",
      "Ajouter une note sur l’expéditeur depuis ce courrier",
    ]) {
      const icon = header.getByRole("button", { name });
      await expect(icon).toBeVisible();
      expect((await icon.boundingBox())!.width).toBeGreaterThanOrEqual(44);
    }

    // One line of 44 px icons, inside the screen, right above the tab bar.
    const bar = reader.getByRole("group", { name: "Actions sur le message" });
    await expect(
      bar.getByRole("button", { name: "Répondre", exact: true }),
    ).toBeVisible();
    // 7 icons, 8 when the mailbox has a junk folder.
    expect([7, 8]).toContain(await bar.getByRole("button").count());
    const boxes = await bar.getByRole("button").evaluateAll((buttons) =>
      buttons.map((button) => {
        const {
          top,
          bottom,
          left,
          right,
          width: w,
          height,
        } = button.getBoundingClientRect();
        return { top, bottom, left, right, w, height };
      }),
    );
    expect(new Set(boxes.map((box) => Math.round(box.top))).size).toBe(1);
    for (const box of boxes) {
      expect(box.w).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(width);
    }
    const barBox = (await bar.boundingBox())!;
    const tabBarBox = (await mainNav(page).boundingBox())!;
    expect(
      Math.abs(barBox.y + barBox.height - tabBarBox.y),
    ).toBeLessThanOrEqual(1.5);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      ),
    ).toBeLessThanOrEqual(0);

    // French only.
    expect(await reader.innerText()).not.toMatch(
      /Attachments|Reply|Forward|Back\b|Show images/,
    );
    await ctx.close();
  });
}

test("on a computer the actions are three groups on one line at the top of the pane", async ({
  browser,
}) => {
  const ctx = await sessionContext(browser, 1440, 900);
  const page = await ctx.newPage();
  await withRichMessage(page, newEmail());
  await page.goto("/#/mail");
  await page.getByRole("button", { name: "Private to root" }).click();

  const reader = page.getByRole("region", { name: "Détail du message" });
  const bar = reader.getByRole("group", { name: "Actions sur le message" });
  await expect(
    bar.getByRole("button", { name: "Répondre", exact: true }),
  ).toBeVisible();
  const subject = reader.getByRole("heading", { name: SUBJECT });
  await expect(subject).toBeVisible();

  const barBox = (await bar.boundingBox())!;
  const subjectBox = (await subject.boundingBox())!;
  expect(barBox.y).toBeLessThan(subjectBox.y);
  const tops = await bar
    .getByRole("button")
    .evaluateAll((buttons) =>
      buttons.map((b) => Math.round(b.getBoundingClientRect().top)),
    );
  expect(new Set(tops).size).toBe(1);
  expect(await bar.locator("[data-separator]:visible").count()).toBe(2);
  await ctx.close();
});

test("the empty reading pane says to pick a conversation on a computer, and is not drawn on a phone", async ({
  browser,
}) => {
  const desktop = await sessionContext(browser, 1440, 900);
  const wide = await desktop.newPage();
  await wide.goto("/#/mail");
  await expect(
    wide.getByText("Choisissez une conversation pour la lire."),
  ).toBeVisible();
  await desktop.close();

  const phone = await sessionContext(browser, 390, 844);
  const narrow = await phone.newPage();
  await narrow.goto("/#/mail");
  await expect(
    narrow.getByRole("button", { name: "Private to root" }),
  ).toBeVisible();
  await expect(
    narrow.getByText("Choisissez une conversation pour la lire."),
  ).toBeHidden();
  await phone.close();
});
