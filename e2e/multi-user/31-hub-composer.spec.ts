import {
  expect,
  test,
  type Browser,
  type BrowserContext,
} from "@playwright/test";
import {
  actors,
  baseUrl,
  fixtureState,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";

// The composer docked in the contact hub (HUB-19): a recipient chip (a choice
// when the contact has several addresses), the subject, one field and three
// icons; send shows its bubble at once; a dragged file shows a dashed overlay
// and becomes a chip; on a phone the composer sits above the tab bar on "Fil"
// only, with 44 px targets and no horizontal scroll.

const people = actors();
const lastName = unique("Turing");
const first = `${unique("zoe hub-composer").replace(/\s+/g, "-")}@example.test`;
const second = `${unique("zoe hub-composer").replace(/\s+/g, "-")}@example.test`;
let contactId = 0;

async function sessionContext(
  browser: Browser,
  viewport: { width: number; height: number },
): Promise<BrowserContext> {
  const [name, ...value] = sessionCookies().a.split("=");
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

test.beforeAll(async () => {
  const created = await people.a.post("/api/contacts", {
    first_name: "Alan",
    last_name: lastName,
    email_jsonb: [
      { email: first, type: "Work" },
      { email: second, type: "Home" },
    ],
    phone_jsonb: [],
  });
  expect(created.status).toBe(201);
  contactId = created.json<{ id: number }>().id;
});

test("sends from the docked composer to the chosen address and shows the bubble at once", async ({
  browser,
}) => {
  const ctx = await sessionContext(browser, { width: 1440, height: 900 });
  const page = await ctx.newPage();
  await page.goto(`/#/contacts/${contactId}/show`);

  const form = page.getByRole("form", { name: `Écrire à Alan ${lastName}` });
  await expect(form).toBeVisible();
  await expect(form.getByText(`À ${first}`)).toBeVisible();
  await form
    .getByRole("combobox", { name: "Destinataire" })
    .selectOption(second);
  await expect(form.getByText(`À ${second}`)).toBeVisible();
  await form.getByRole("textbox", { name: "Objet" }).fill("Rendez-vous");
  await form.getByRole("textbox", { name: "Message" }).fill("Bonjour Alan");

  // The sent bubble gives way to the timeline's own bubble as soon as the
  // refetched timeline holds the mail. Hold that refetch so the bubble's "Envoyé"
  // status is observed deterministically, then release it.
  let releaseTimeline = () => {};
  const timelineHeld = new Promise<void>((resolve) => {
    releaseTimeline = resolve;
  });
  await page.route(/\/api\/contacts\/\d+\/timeline/, async (route) => {
    await timelineHeld;
    await route.continue();
  });

  const before = (await fixtureState()).mailSubmissions;
  await form.getByRole("button", { name: "Envoyer" }).click();

  const bubble = page.getByRole("listitem").filter({ hasText: "Bonjour Alan" });
  await expect(bubble).toBeVisible();
  await expect(bubble.getByText("Envoyé")).toBeVisible();
  releaseTimeline();
  await expect(
    page.getByRole("article", { name: /^Envoyé à Alan/ }),
  ).toBeVisible();
  await expect(form.getByRole("textbox", { name: "Message" })).toHaveValue("");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await expect
    .poll(async () => (await fixtureState()).mailSubmissions)
    .toBe(before + 1);
  const stored = JSON.parse((await fixtureState()).lastSubmission) as {
    subject: string;
    to: { email: string }[];
  };
  expect(stored.subject).toBe("Rendez-vous");
  expect(stored.to.map((t) => t.email)).toEqual([second]);
  await ctx.close();
});

test("a dragged file shows the dashed overlay over the thread and becomes a chip", async ({
  browser,
}) => {
  const ctx = await sessionContext(browser, { width: 1440, height: 900 });
  const page = await ctx.newPage();
  await page.goto(`/#/contacts/${contactId}/show`);
  const form = page.getByRole("form", { name: `Écrire à Alan ${lastName}` });
  await expect(form).toBeVisible();

  const transfer = await page.evaluateHandle(() => {
    const data = new DataTransfer();
    data.items.add(new File(["x"], "devis.pdf", { type: "application/pdf" }));
    return data;
  });
  await form.dispatchEvent("dragover", { dataTransfer: transfer });
  const overlay = page.getByTestId("hub-drop-overlay");
  await expect(overlay).toHaveText("Déposer pour joindre");
  await expect(overlay).toHaveCSS("border-top-style", "dashed");

  await form.dispatchEvent("drop", { dataTransfer: transfer });
  await expect(overlay).toHaveCount(0);
  await expect(form.getByText(/devis\.pdf/)).toBeVisible();
  await expect(
    form.getByRole("button", { name: "Retirer devis.pdf" }),
  ).toBeVisible();
  await ctx.close();
});

for (const width of [360, 390, 430]) {
  test(`on a phone at ${width} px the composer sits above the tab bar on "Fil" only, with 44 px targets`, async ({
    browser,
  }) => {
    const ctx = await sessionContext(browser, { width, height: 800 });
    const page = await ctx.newPage();
    await page.goto(`/#/contacts/${contactId}/show`);
    const form = page.getByRole("form", { name: `Écrire à Alan ${lastName}` });
    await expect(form).toBeVisible();

    const bar = page.getByRole("navigation", { name: "Navigation principale" });
    const formBox = (await form.boundingBox())!;
    const barBox = (await bar.boundingBox())!;
    expect(formBox.y + formBox.height).toBeLessThanOrEqual(barBox.y + 1);

    const controls = form.locator(
      "button, select, input:not([type=file]), textarea",
    );
    const count = await controls.count();
    expect(count).toBeGreaterThanOrEqual(5);
    for (let i = 0; i < count; i++) {
      const box = (await controls.nth(i).boundingBox())!;
      const label = await controls
        .nth(i)
        .evaluate((el) => `${el.tagName} ${el.getAttribute("aria-label")}`);
      expect(box.height, label).toBeGreaterThanOrEqual(43.5);
      if (await controls.nth(i).evaluate((el) => el.tagName === "BUTTON")) {
        expect(box.width).toBeGreaterThanOrEqual(43.5);
      }
    }
    const metrics = await page.evaluate(() => ({
      page: document.documentElement.scrollWidth,
      view: innerWidth,
    }));
    expect(metrics.page).toBeLessThanOrEqual(metrics.view);

    await page.getByRole("tab", { name: "Infos" }).click();
    await expect(form).toHaveCount(0);
    await page.getByRole("tab", { name: "Fil" }).click();
    await expect(form).toBeVisible();
    await ctx.close();
  });
}
