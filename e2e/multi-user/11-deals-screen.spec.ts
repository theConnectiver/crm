import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import {
  actors,
  baseUrl,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";

// The Affaires screens (UX-Deals), through the page signed in as the
// super-admin: the board loads clean, a stage added through the API is a
// column after a refresh, a card changes stage and stays there, and a deal is
// created and edited from the screens. The session is the one the global setup
// stored for root.

test.describe.configure({ mode: "serial" });

type Deal = {
  id: number;
  name: string;
  stage: string;
  owner_id: number | null;
  sales_id: number | null;
};
type Def = { id: number; key: string };

const people = actors();
let context: BrowserContext;
let page: Page;
let companyId: number;
let companyName: string;
let stageKey: string;
let stageLabel: string;

test.beforeAll(async ({ browser }) => {
  context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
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
  page = await context.newPage();
  companyName = unique("Société deals-screen");
  const company = await people.root.post("/api/companies", {
    name: companyName,
  });
  expect(company.status).toBe(201);
  companyId = company.json<{ id: number }>().id;
});

test.afterAll(async () => {
  await context.close();
});

/**
 * UA 4: from now on, every console error, page error, CSP violation and HTTP
 * response >= 400 of the page lands in the returned list, which a test asserts
 * empty after the screen has loaded.
 */
const watchLoadProblems = async (target: Page): Promise<string[]> => {
  const problems: string[] = [];
  target.on(
    "console",
    (m) => m.type() === "error" && problems.push(`console: ${m.text()}`),
  );
  target.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  target.on(
    "response",
    (r) => r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`),
  );
  await target.addInitScript(() =>
    document.addEventListener("securitypolicyviolation", (e) =>
      console.error(`csp: ${e.violatedDirective} ${e.blockedURI}`),
    ),
  );
  return problems;
};

const makeDeal = async (name: string, stage: string): Promise<Deal> => {
  const made = await people.root.post("/api/deals", {
    name,
    company_id: companyId,
    stage,
    amount: 1000,
    index: 0,
  });
  expect(made.status).toBe(201);
  return made.json<Deal>();
};

test("the board loads clean, with the built-in stages in French", async () => {
  await makeDeal(unique("Première"), "opportunity");
  const problems = await watchLoadProblems(page);
  await page.goto("/#/deals");
  await expect(
    page.getByRole("heading", { name: /Affaires/, level: 1 }),
  ).toBeVisible();
  await expect(page.getByRole("region", { name: "Opportunité" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(problems).toEqual([]);
});

test("a stage added through the API is a column after a refresh", async () => {
  stageKey = `stage_${Date.now()}`;
  stageLabel = `Étape ${stageKey.slice(-5)}`;
  const existing = (await people.root.get("/api/meta/pipelines")).json<Def[]>();
  let pipelineId = existing[0]?.id;
  if (pipelineId === undefined) {
    const pipeline = await people.root.post("/api/meta/pipelines", {
      key: "ventes",
      label: "Ventes",
    });
    expect(pipeline.status).toBe(201);
    pipelineId = pipeline.json<Def>().id;
    for (const [position, [key, label]] of [
      ["opportunity", "Opportunité"],
      ["won", "Gagnée"],
    ].entries()) {
      const stage = await people.root.post("/api/meta/stages", {
        pipeline_id: pipelineId,
        key,
        label,
        position,
      });
      expect(stage.status).toBe(201);
    }
  }
  const added = await people.root.post("/api/meta/stages", {
    pipeline_id: pipelineId,
    key: stageKey,
    label: stageLabel,
    position: 50,
  });
  expect(added.status).toBe(201);

  await page.goto("/#/deals");
  await page.reload();

  await expect(page.getByRole("region", { name: stageLabel })).toBeVisible();
});

test("a card changes stage by drag and drop and stays there after a reload", async () => {
  const name = unique("Glisser");
  const deal = await makeDeal(name, "opportunity");
  await page.goto("/#/deals");
  await page.reload();
  const card = page
    .getByRole("region", { name: "Opportunité" })
    .getByText(name);
  await expect(card).toBeVisible();
  const target = page.getByRole("region", { name: stageLabel });
  await expect(target).toBeVisible();

  const from = (await card.boundingBox())!;
  const to = (await target.boundingBox())!;
  await page.mouse.move(from.x + 10, from.y + 5);
  await page.mouse.down();
  await page.mouse.move(from.x + 20, from.y + 20, { steps: 5 });
  await page.mouse.move(to.x + to.width / 2, to.y + 80, { steps: 20 });
  const saved = page.waitForResponse(
    (r) =>
      /\/api\/deals\/\d+$/.test(r.url()) &&
      r.request().method() === "PATCH" &&
      r.status() === 200,
  );
  await page.mouse.up();
  await saved;

  await page.reload();
  await expect(target.getByText(name)).toBeVisible();
  const after = (await people.root.get(`/api/deals/${deal.id}`)).json<Deal>();
  expect(after.stage).toBe(stageKey);
});

test("a deal is created from the screen, owned by the creator, without sales_id", async () => {
  const name = unique("Nouvelle");
  await page.goto("/#/deals/create");
  await page.getByLabel("Nom", { exact: false }).first().fill(name);
  await page.getByRole("combobox", { name: /Entreprise/ }).click();
  await page.getByRole("option", { name: companyName }).click();
  await page.getByLabel("Date de clôture prévue").fill("05/03/2030");
  await page.getByRole("button", { name: "Enregistrer" }).click();

  await expect(page.getByRole("region", { name: "Opportunité" })).toBeVisible();
  await expect(page.getByText(name)).toBeVisible();
  const list = (
    await people.root.get(`/api/deals?name=${encodeURIComponent(name)}`)
  ).json<Deal[]>();
  expect(list).toHaveLength(1);
  const users = (await people.root.get("/api/users")).json<
    { id: number; role: string }[]
  >();
  expect(list[0].sales_id).toBeNull();
  expect(
    (list[0] as unknown as { expected_closing_date: string })
      .expected_closing_date,
  ).toBe("2030-03-05");
  expect(users.map((u) => u.id)).toContain(list[0].owner_id);
});

test("a deal is edited from its record", async () => {
  const name = unique("Modifiable");
  const deal = await makeDeal(name, "opportunity");
  await page.goto(`/#/deals/${deal.id}/show`);
  await expect(
    page.getByRole("dialog").locator("[data-page-header-title]"),
  ).toHaveText(name);
  await page.getByRole("link", { name: "Éditer" }).click();
  await page
    .getByLabel("Nom", { exact: false })
    .first()
    .fill(`${name} modifiée`);
  await page.getByRole("button", { name: "Enregistrer" }).click();

  await expect(
    page.getByRole("dialog").locator("[data-page-header-title]"),
  ).toHaveText(`${name} modifiée`);
  const after = (await people.root.get(`/api/deals/${deal.id}`)).json<Deal>();
  expect(after.name).toBe(`${name} modifiée`);
});

const noPageScroll = () =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );

// Every control a finger has to hit is at least 44 px high.
const smallControls = async (scope: string) => {
  // A dialog opens scaled to 95%: measure once its animation is over.
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== "running"),
  );
  return page.evaluate((root) => {
    const found: string[] = [];
    const selector =
      "button, a[href], input, select, textarea, [role=combobox]";
    document.querySelectorAll(`${root} ${selector}`).forEach((el) => {
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      if (box.width === 0 || box.height === 0 || style.visibility === "hidden")
        return;
      if (el instanceof HTMLInputElement && el.type === "hidden") return;
      // The shell's skip link is visually hidden until focused.
      if (el.getAttribute("href") === "#main" || box.height <= 1) return;
      if (box.height < 43.5)
        found.push(
          `${el.tagName} ${el.getAttribute("aria-label") ?? el.textContent?.trim().slice(0, 20) ?? ""} ${Math.round(box.height)}px`,
        );
    });
    return found;
  }, scope);
};

// One surface: no closed frame (border on four sides) or shadow inside another
// one, below the dialog itself.
const nestedFrames = (scope: string) =>
  page.evaluate((root) => {
    const isFrame = (el: Element) => {
      const style = getComputedStyle(el);
      const closed = ["Top", "Right", "Bottom", "Left"].every(
        (side) =>
          parseFloat(
            style.getPropertyValue(`border-${side.toLowerCase()}-width`),
          ) > 0 &&
          style.getPropertyValue(`border-${side.toLowerCase()}-style`) !==
            "none",
      );
      return closed || style.boxShadow !== "none";
    };
    const top = document.querySelector(root)!;
    const found: string[] = [];
    top.querySelectorAll("*").forEach((el) => {
      if (!isFrame(el)) return;
      for (let up = el.parentElement; up && up !== top; up = up.parentElement) {
        if (isFrame(up)) {
          found.push(
            `${el.tagName}.${String(el.className).slice(0, 40)} inside ${up.tagName}.${String(up.className).slice(0, 40)}`,
          );
          break;
        }
      }
    });
    return found;
  }, scope);

// The form footer: Cancel and Save are whole on screen, touch sized, apart.
const footerControls = async () => {
  const toolbar = page.getByRole("dialog").getByRole("toolbar");
  await toolbar.scrollIntoViewIfNeeded();
  return page.evaluate(() => {
    const boxes = [
      ...document.querySelectorAll("[role=dialog] [role=toolbar] button"),
    ].map((b) => b.getBoundingClientRect());
    const problems: string[] = [];
    boxes.forEach((box, i) => {
      if (box.left < 0 || box.right > window.innerWidth + 0.5)
        problems.push(`button ${i} cut horizontally`);
      if (box.top < 0 || box.bottom > window.innerHeight + 0.5)
        problems.push(`button ${i} cut vertically`);
      if (box.height < 43.5) problems.push(`button ${i} is ${box.height}px`);
      if (i > 0 && box.left < boxes[i - 1].right - 0.5)
        problems.push(`button ${i} overlaps the previous one`);
    });
    if (boxes.length < 2) problems.push("footer has fewer than two buttons");
    return problems;
  });
};

// The Contacts field has the same left and right edges as the Name field.
const alignedWithName = () =>
  page.evaluate(() => {
    const edge = (selector: string) => {
      const box = document.querySelector(selector)!.getBoundingClientRect();
      return [Math.round(box.left), Math.round(box.right)];
    };
    return {
      name: edge('[role=dialog] [data-field="name"]'),
      contacts: edge('[role=dialog] [data-field="contact_ids"]'),
    };
  });

for (const width of [390, 360]) {
  test(`the main path works at ${width} px: board, move, create, edit`, async () => {
    // The file shares one address: take a fresh request budget for this path.
    await context.setExtraHTTPHeaders({ "x-forwarded-for": freshAddress() });
    await page.setViewportSize({ width, height: 780 });
    const name = unique("Mobile");
    const deal = await makeDeal(name, "opportunity");

    // The board: no page scroll, nothing cut, rows and selects are touch sized.
    await page.goto("/#/deals");
    await page.reload();
    await expect(
      page.getByRole("tab", { name: new RegExp(`^${stageLabel}`) }),
    ).toBeVisible();
    expect(await noPageScroll()).toBeLessThanOrEqual(0);
    expect(await smallControls("main")).toEqual([]);

    // Moving a deal with a finger: the stage control of its row, one small
    // control per row, so the board stays short.
    const stageControl = page.getByLabel(
      new RegExp(`Déplacer\\W+${name}\\W+vers`),
    );
    expect((await stageControl.boundingBox())!.width).toBeLessThan(60);
    const moved = page.waitForResponse(
      (r) =>
        /\/api\/deals\/\d+$/.test(r.url()) &&
        r.request().method() === "PATCH" &&
        r.status() === 200,
    );
    await page
      .getByLabel(new RegExp(`Déplacer\\W+${name}\\W+vers`))
      .selectOption(stageKey);
    await moved;
    await page.reload();
    await page.getByRole("tab", { name: new RegExp(`^${stageLabel}`) }).click();
    await expect(
      page.getByRole("region", { name: stageLabel }).getByText(name),
    ).toBeVisible();
    expect(
      (await people.root.get(`/api/deals/${deal.id}`)).json<Deal>().stage,
    ).toBe(stageKey);

    // Create.
    const problems = await watchLoadProblems(page);
    const created = unique("Créée");
    await page.goto("/#/deals/create");
    await expect(page.getByRole("dialog")).toBeVisible();
    expect(await noPageScroll()).toBeLessThanOrEqual(0);
    expect(await smallControls("[role=dialog]")).toEqual([]);
    expect(await nestedFrames("[role=dialog]")).toEqual([]);
    const aligned = await alignedWithName();
    expect(aligned.contacts).toEqual(aligned.name);
    expect(await footerControls()).toEqual([]);
    await page.getByLabel("Nom", { exact: false }).first().fill(created);
    await page.getByRole("combobox", { name: /Entreprise/ }).click();
    await page.getByRole("option", { name: companyName }).click();
    // The closing date is typed in French, whatever the language of the browser.
    const closing = page.getByLabel("Date de clôture prévue");
    await expect(closing).toHaveAttribute("placeholder", "jj/mm/aaaa");
    await closing.fill("05/03/2030");
    // The contacts and categories lists open over the form, inside the screen.
    for (const field of ["Contacts", "Catégories"]) {
      await page.getByRole("combobox", { name: field }).click();
      const list = page.locator("[data-slot=popover-content][data-open]");
      await expect(list).toBeVisible();
      const box = (await list.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width + 0.5);
      expect(await noPageScroll()).toBeLessThanOrEqual(0);
      await page.keyboard.press("Escape");
      await expect(list).toBeHidden();
    }
    // Two chosen categories are chips in the same surface, each removable by a
    // 44 px button, with no frame of its own.
    await page.getByRole("combobox", { name: "Catégories" }).click();
    await page.getByRole("option", { name: "Rédaction" }).click();
    await page.getByRole("option", { name: "Autre" }).click();
    await page.keyboard.press("Escape");
    await expect(
      page.locator("[data-slot=popover-content][data-open]"),
    ).toBeHidden();
    const remove = page.getByRole("button", { name: "Retirer Rédaction" });
    await expect(remove).toBeVisible();
    expect((await remove.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
    expect(await nestedFrames("[role=dialog]")).toEqual([]);
    expect(await noPageScroll()).toBeLessThanOrEqual(0);
    await page.screenshot({
      path: `${process.env.E2E_SHOTS ?? "test-results"}/after2__${width}.png`,
    });
    await remove.click();
    await expect(remove).toBeHidden();
    await expect(
      page.getByRole("button", { name: "Retirer Autre" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Enregistrer" }).click();
    // The dialog closes as soon as the deal is saved.
    await expect(page.locator("[role=dialog][data-open]")).toBeHidden();
    await expect(page.getByText(created)).toBeVisible();
    const saved = (
      await people.root.get(`/api/deals?name=${encodeURIComponent(created)}`)
    ).json<{ expected_closing_date: string }[]>();
    expect(saved[0].expected_closing_date).toBe("2030-03-05");

    // Edit.
    await page.goto(`/#/deals/${deal.id}/show`);
    await expect(
      page.getByRole("dialog").locator("[data-page-header-title]"),
    ).toHaveText(name);
    expect(await smallControls("[role=dialog]")).toEqual([]);
    await page.getByRole("link", { name: "Éditer" }).click();
    await expect(
      page.getByLabel("Nom", { exact: false }).first(),
    ).toBeVisible();
    expect(await smallControls("[role=dialog]")).toEqual([]);
    expect(await nestedFrames("[role=dialog]")).toEqual([]);
    const editAligned = await alignedWithName();
    expect(editAligned.contacts).toEqual(editAligned.name);
    expect(await footerControls()).toEqual([]);
    await page.getByLabel("Nom", { exact: false }).first().fill(`${name} bis`);
    await page.getByRole("button", { name: "Enregistrer" }).click();
    await expect(
      page.getByRole("dialog").locator("[data-page-header-title]"),
    ).toHaveText(`${name} bis`);
    expect(
      (await people.root.get(`/api/deals/${deal.id}`)).json<Deal>().name,
    ).toBe(`${name} bis`);
    // UA 4 over the whole path of this width.
    expect(problems).toEqual([]);
  });
}

// UX-IconActions-2: the Affaires screen has no sideways scroll at 360 px, empty
// and filled. The empty list used to put two text buttons side by side (371 px).
const sidewaysOverflow = (target: Page) =>
  target.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );

test("Affaires at 360 px: no sideways scroll, empty list and filled list", async ({
  browser,
}) => {
  // Its own client address: the server caps a minute at 300 requests per address
  // and the screens above already spend nearly all of that budget on `page`'s.
  const phoneContext = await browser.newContext({
    viewport: { width: 360, height: 780 },
    extraHTTPHeaders: { "x-forwarded-for": freshAddress() },
  });
  try {
    const [name, ...value] = sessionCookies().root.split("=");
    await phoneContext.addCookies([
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
    await checkAffairesAt360(await phoneContext.newPage());
  } finally {
    await phoneContext.close();
  }
});

const checkAffairesAt360 = async (page: Page) => {
  // Empty list: the API answers no deal, whatever the other specs created.
  const empty = /\/api\/deals(\?.*)?$/;
  await page.route(empty, (route) =>
    route.request().method() === "GET"
      ? route.fulfill({
          status: 200,
          contentType: "application/json",
          headers: { "Content-Range": "items 0-0/0" },
          body: "[]",
        })
      : route.fallback(),
  );
  await page.goto("/#/deals");
  await page.reload();
  await expect(
    page.getByRole("heading", { name: /Aucune affaire/i, level: 1 }),
  ).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(await sidewaysOverflow(page)).toBeLessThanOrEqual(0);
  await page.unroute(empty);

  // Filled list.
  await makeDeal(unique("Remplie"), "opportunity");
  await page.goto("/#/deals");
  await page.reload();
  await expect(page.getByRole("region", { name: "Opportunité" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(await sidewaysOverflow(page)).toBeLessThanOrEqual(0);
};
