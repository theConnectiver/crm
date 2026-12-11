import { expect, test, type Browser, type Page } from "@playwright/test";
import { baseUrl, freshAddress, sessionCookies } from "./support.ts";

// Compose window (Domain 28, UI-40): one centred column of about 720 px at 1440,
// no console or CSP error while opening and typing, no draft from an untouched
// reply, and 44 px targets on a phone.

const open = async (browser: Browser, width: number, height: number) => {
  const context = await browser.newContext({
    viewport: { width, height },
    isMobile: width < 768,
    hasTouch: width < 768,
    locale: "fr-FR",
    extraHTTPHeaders: { "x-forwarded-for": freshAddress() },
  });
  const [name, ...value] = sessionCookies().root.split("=");
  await context.addCookies([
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
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("console", (m) => {
    if (
      (m.type() === "error" || m.type() === "warning") &&
      !m.text().includes("/render") && // the reader frame is another screen
      // The fixture breaks one mailbox on purpose (account "d"): its failing
      // folder request is expected, not a defect of the compose window.
      !/\/api\/mail\/accounts\/d\/mailboxes$/.test(m.location().url)
    ) {
      problems.push(m.text());
    }
  });
  page.on("pageerror", (e) => problems.push(e.message));
  await page.route("**/messages/*/render*", (route) =>
    route.fulfill({
      contentType: "text/html; charset=utf-8",
      headers: { "content-security-policy": "default-src 'none'" },
      body: "<!doctype html><body><p>Hello</p></body>",
    }),
  );
  return { context, page, problems };
};

const drafts = (page: Page) => {
  const posts: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && /\/drafts(\?|$)/.test(r.url())) {
      posts.push(r.url());
    }
  });
  return posts;
};

test("full-screen compose is a centred 720 px column and logs no error", async ({
  browser,
}) => {
  const { context, page, problems } = await open(browser, 1440, 900);
  await page.goto("/#/mail");
  await page.getByRole("button", { name: "Nouveau message" }).click();
  await page.getByRole("button", { name: "Plein écran ou panneau" }).click();
  const subject = page.getByRole("textbox", { name: "Objet" });
  await expect(subject).toBeVisible();
  await subject.fill("Bonjour");
  const body = page.getByRole("textbox", { name: "Message" });
  await body.click();
  await page.keyboard.type("Texte en gras", { delay: 5 });
  await page.keyboard.press("Control+a");
  await page.getByRole("button", { name: "Gras" }).click();
  await page.keyboard.type("suite");

  const box = await subject.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left, right: innerWidth - r.right, width: r.width };
  });
  expect(box.width).toBeGreaterThan(640);
  expect(box.width).toBeLessThanOrEqual(720);
  expect(Math.abs(box.left - box.right)).toBeLessThan(2);
  expect(problems).toEqual([]);
  await context.close();
});

for (const width of [360, 390, 430]) {
  test(`an untouched reply leaves no draft and targets are 44 px at ${width} px`, async ({
    browser,
  }) => {
    const { context, page, problems } = await open(browser, width, 780);
    const posts = drafts(page);
    await page.goto("/#/mail");
    await page.getByRole("button", { name: "Private to root" }).click();
    await page.getByRole("button", { name: "Répondre", exact: true }).click();
    const send = page.getByRole("button", { name: "Envoyer", exact: true });
    await expect(send).toBeVisible();

    const small = await page
      .getByRole("dialog")
      .locator("button")
      .evaluateAll((els) =>
        els
          .map((el) => el.getBoundingClientRect())
          .filter((r) => r.width > 0 && (r.width < 44 || r.height < 44))
          .map((r) => `${r.width}x${r.height}`),
      );
    expect(small).toEqual([]);

    await page
      .getByRole("button", { name: "Fermer", exact: true })
      .last()
      .click();
    await expect(send).toBeHidden();
    await page.waitForTimeout(2000);
    expect(posts).toEqual([]);
    expect(problems).toEqual([]);
    await context.close();
  });
}

test("an untouched reply leaves no draft at 1440 px", async ({ browser }) => {
  const { context, page } = await open(browser, 1440, 900);
  const posts = drafts(page);
  await page.goto("/#/mail");
  await page.getByRole("button", { name: "Private to root" }).click();
  await page.getByRole("button", { name: "Répondre", exact: true }).click();
  const send = page.getByRole("button", { name: "Envoyer", exact: true });
  await expect(send).toBeVisible();
  await page
    .getByRole("button", { name: "Fermer", exact: true })
    .last()
    .click();
  await expect(send).toBeHidden();
  await page.waitForTimeout(2000);
  expect(posts).toEqual([]);
  await context.close();
});
