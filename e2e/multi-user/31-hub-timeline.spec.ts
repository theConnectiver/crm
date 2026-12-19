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

// The timeline of the contact hub (HUB-16): a log of mail bubbles in date order
// with day separators and subject headings, the quoted history behind an icon,
// the original in a sandboxed frame, attachments as chips, an error state with
// a retry. The server answers are stubbed (no mail index can be seeded here).
// At 360, 390 and 430 px, targets >= 44 px, French only.

test.describe.configure({ mode: "serial" });

const people = actors();
const lastName = unique("Timeline");
let contactId = 0;

const at = (daysAgo: number, hour: number, minute: number): number => {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hour, minute, 0, 0);
  return d.getTime();
};
const mail = (
  id: string,
  ts: number,
  direction: "in" | "out",
  subject: string,
) => ({
  id,
  kind: "mail",
  ts,
  threadId: "t1",
  direction,
  mailboxRole: direction === "in" ? "inbox" : "sent",
  subject,
  hasAttachment: false,
  senderVerified: true,
});
const NEWEST = [
  mail("m3", at(0, 14, 2), "in", "Facture"),
  mail("m2", at(1, 9, 30), "out", "Re: Devis"),
];
const OLDER = [mail("m1", at(3, 16, 45), "in", "Devis")];
const TEXTS: Record<string, string> = {
  m3: "Merci, c'est validé.\n\nLe lun. 5 déc. 2026 à 10:00, Ada a écrit :\n> Voici le devis.",
  m2: "Voici le devis demandé.",
  m1: "Bonjour, pouvez-vous m'envoyer un devis ?",
};
const TIMELINE = /\/api\/contacts\/\d+\/timeline/;

async function sessionContext(
  browser: Browser,
  viewport: { width: number; height: number },
  reducedMotion: "reduce" | "no-preference" = "no-preference",
): Promise<BrowserContext> {
  const [name, ...value] = sessionCookies().root.split("=");
  const ctx = await browser.newContext({
    viewport,
    locale: "fr-FR",
    reducedMotion,
    isMobile: viewport.width < 760,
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

async function stub(page: Page, requests: string[] = []) {
  await page.route(TIMELINE, (route) => {
    const url = new URL(route.request().url());
    const cursor = url.searchParams.get("cursor");
    requests.push(`${url.searchParams.get("kinds")}|${cursor ?? ""}`);
    return route.fulfill({
      json:
        cursor === "c2"
          ? { items: OLDER, nextCursor: null }
          : { items: NEWEST, nextCursor: "c2" },
    });
  });
  await page.route(/\/messages\/[^/]+\/content/, (route) => {
    const id = /\/messages\/([^/]+)\/content/.exec(route.request().url())![1];
    return route.fulfill({
      json: {
        id,
        threadId: "t1",
        subject: "",
        from: [],
        to: [],
        cc: [],
        replyTo: [],
        receivedAt: null,
        document: "",
        text: TEXTS[id] ?? "",
        remoteImages: 0,
        imagesShown: false,
        attachments:
          id === "m2"
            ? [
                {
                  blobId: "b1",
                  name: "devis.pdf",
                  type: "application/pdf",
                  size: 2048,
                  inline: false,
                },
              ]
            : [],
      },
    });
  });
  await page.route(/\/messages\/[^/]+\/render/, (route) =>
    route.fulfill({
      contentType: "text/html; charset=utf-8",
      headers: { "content-security-policy": "default-src 'none'" },
      body: "<!doctype html><body><p>Original du message</p></body>",
    }),
  );
}

const logOf = (page: Page) =>
  page.getByRole("log", { name: "Échanges avec le contact" });

test.beforeAll(async () => {
  const ada = await people.root.post("/api/contacts", {
    first_name: "Ada",
    last_name: lastName,
    email_jsonb: [],
    phone_jsonb: [],
  });
  expect(ada.status).toBe(201);
  contactId = ada.json<{ id: number }>().id;
});

test("at 1440 px the thread is a log of bubbles in date order with separators and headings", async ({
  browser,
}) => {
  const ctx = await sessionContext(browser, { width: 1440, height: 900 });
  const page = await ctx.newPage();
  const requests: string[] = [];
  await stub(page, requests);
  await page.goto(`/#/contacts/${contactId}/show`);

  const log = logOf(page);
  await expect(log).toHaveAttribute("aria-live", "polite");
  await expect(log.getByRole("article")).toHaveCount(3);
  const names = await log
    .getByRole("article")
    .evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")));
  expect(names[0]).toMatch(/^Reçu de Ada, .+ 16:45$/);
  expect(names[1]).toMatch(/^Envoyé à Ada, .+ 09:30$/);
  expect(names[2]).toMatch(/^Reçu de Ada, .+ 14:02$/);

  // The presence line asks for mail only; the thread names the sorted kinds
  // that have a card (mail, the calendar kinds and the record kinds), and its
  // second page carries the cursor of the first page.
  expect(requests[0]).toBe("mail|");
  expect(requests).toContain(
    "deal,detected,event,invitation,link,mail,note,task|",
  );
  expect(requests.some((r) => r.endsWith("|c2"))).toBe(true);

  await expect(log.getByRole("separator", { name: "Hier" })).toBeVisible();
  await expect(
    log.getByRole("separator", { name: "Aujourd'hui" }),
  ).toBeVisible();
  await expect(log.getByRole("heading", { level: 2 })).toHaveText([
    "Devis",
    "Facture",
  ]);

  const boxes = await log
    .getByRole("article")
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().left));
  expect(boxes[1]).toBeGreaterThan(boxes[0]);

  // Presence line in the header.
  await expect(page.locator('[data-slot="hub-presence"]')).toContainText(
    "Dernier échange",
  );
  await ctx.close();
});

test("the new part shows, the history hides behind an icon, the original opens sandboxed, files are chips", async ({
  browser,
}) => {
  const ctx = await sessionContext(browser, { width: 1440, height: 900 });
  const page = await ctx.newPage();
  await stub(page);
  await page.goto(`/#/contacts/${contactId}/show`);

  const log = logOf(page);
  const bubble = log.getByRole("article", { name: /^Reçu de Ada, .+ 14:02$/ });
  await expect(bubble.getByText("Merci, c'est validé.")).toBeVisible();
  await expect(log.getByText("Voici le devis.", { exact: true })).toHaveCount(
    0,
  );
  await bubble.getByRole("button", { name: "Afficher l'historique" }).click();
  await expect(bubble.getByText(/> Voici le devis\./)).toBeVisible();

  const chip = log.getByRole("link", { name: "Télécharger devis.pdf" });
  await expect(chip).toBeVisible();
  await expect(chip).toHaveAttribute("href", /\/blobs\/b1/);

  await expect(bubble.locator("iframe")).toHaveCount(0);
  await bubble.getByRole("button", { name: "Voir l'original" }).click();
  const frame = bubble.locator("iframe");
  const tokens = ((await frame.getAttribute("sandbox")) ?? "").split(/\s+/);
  for (const token of [
    "allow-scripts",
    "allow-popups",
    "allow-popups-to-escape-sandbox",
  ])
    expect(tokens).toContain(token);
  for (const token of [
    "allow-same-origin",
    "allow-forms",
    "allow-top-navigation",
  ])
    expect(tokens).not.toContain(token);
  await expect(frame).toHaveAttribute(
    "src",
    /\/messages\/m3\/render\?images=false$/,
  );
  await expect(
    bubble.frameLocator("iframe").getByText("Original du message"),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await ctx.close();
});

for (const width of [360, 390, 430]) {
  test(`on a phone at ${width} px the log fits, starts under the tab strip and keeps 44 px targets`, async ({
    browser,
  }) => {
    const ctx = await sessionContext(browser, { width, height: 780 });
    const page = await ctx.newPage();
    await stub(page);
    await page.goto(`/#/contacts/${contactId}/show`);

    const log = logOf(page);
    await expect(log.getByRole("article")).toHaveCount(3);

    const probe = await page.evaluate(() => {
      const log = document.querySelector('[data-slot="hub-timeline"]')!;
      const small = [...log.querySelectorAll<HTMLElement>("button, a")]
        .map((el) => el.getBoundingClientRect())
        .filter(
          (r) =>
            r.width > 0 &&
            (Math.round(r.width) < 44 || Math.round(r.height) < 44),
        )
        .map((r) => `${Math.round(r.width)}x${Math.round(r.height)}`);
      return {
        top: log.getBoundingClientRect().top,
        small,
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      };
    });
    // Shell geometry (PageHeader, 0e85499 and 886ade7): top bar 52 + header
    // (44 px crumb row, 44 px title row, meta) + tab strip 44 + paddings = 285 px.
    expect(probe.top).toBeLessThanOrEqual(288);
    expect(probe.small).toEqual([]);
    expect(probe.scrollWidth).toBe(probe.clientWidth);
    await ctx.close();
  });
}

test("a failing load shows the error state and Réessayer loads the thread", async ({
  browser,
}) => {
  const ctx = await sessionContext(browser, { width: 390, height: 780 });
  const page = await ctx.newPage();
  let failing = true;
  await page.route(TIMELINE, (route) =>
    failing
      ? route.fulfill({ status: 500, json: { message: "boom" } })
      : route.fulfill({ json: { items: [], nextCursor: null } }),
  );
  await page.goto(`/#/contacts/${contactId}/show`);

  const log = logOf(page);
  await expect(log.getByRole("alert")).toBeVisible({ timeout: 20_000 });
  failing = false;
  await log.getByRole("button", { name: "Réessayer" }).click();
  await expect(log.getByText("Aucun échange avec Ada")).toBeVisible();
  await ctx.close();
});

test("the bubble animation is off under reduced motion", async ({
  browser,
}) => {
  const ctx = await sessionContext(
    browser,
    { width: 390, height: 780 },
    "reduce",
  );
  const page = await ctx.newPage();
  await stub(page);
  await page.goto(`/#/contacts/${contactId}/show`);

  await expect(logOf(page).getByRole("article").first()).toHaveCSS(
    "animation-name",
    "none",
  );
  await ctx.close();
});
