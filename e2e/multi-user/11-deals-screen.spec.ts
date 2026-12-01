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
  companyName = unique("Société");
  const company = await people.root.post("/api/companies", {
    name: companyName,
  });
  expect(company.status).toBe(201);
  companyId = company.json<{ id: number }>().id;
});

test.afterAll(async () => {
  await context.close();
});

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
  const problems: string[] = [];
  page.on(
    "console",
    (m) => m.type() === "error" && problems.push(`console: ${m.text()}`),
  );
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on(
    "response",
    (r) => r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`),
  );
  await page.addInitScript(() =>
    document.addEventListener("securitypolicyviolation", (e) =>
      console.error(`csp: ${e.violatedDirective} ${e.blockedURI}`),
    ),
  );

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
  await page.mouse.move(to.x + to.width / 2, to.y + 40, { steps: 20 });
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
  expect(users.map((u) => u.id)).toContain(list[0].owner_id);
});

test("a deal is edited from its record", async () => {
  const name = unique("Modifiable");
  const deal = await makeDeal(name, "opportunity");
  await page.goto(`/#/deals/${deal.id}/show`);
  await expect(page.getByRole("dialog").getByText(name)).toBeVisible();
  await page.getByRole("link", { name: "Éditer" }).click();
  await page
    .getByLabel("Nom", { exact: false })
    .first()
    .fill(`${name} modifiée`);
  await page.getByRole("button", { name: "Enregistrer" }).click();

  await expect(
    page.getByRole("dialog").getByText(`${name} modifiée`),
  ).toBeVisible();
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

for (const width of [390, 360]) {
  test(`the main path works at ${width} px: board, move, create, edit`, async () => {
    await page.setViewportSize({ width, height: 780 });
    const name = unique("Mobile");
    const deal = await makeDeal(name, "opportunity");

    // The board: no page scroll, nothing cut, rows and selects are touch sized.
    await page.goto("/#/deals");
    await page.reload();
    await expect(page.getByRole("region", { name: stageLabel })).toBeVisible();
    expect(await noPageScroll()).toBeLessThanOrEqual(0);
    expect(await smallControls("main")).toEqual([]);

    // Moving a deal with a finger: the select of its row.
    const saved = page.waitForResponse(
      (r) =>
        /\/api\/deals\/\d+$/.test(r.url()) &&
        r.request().method() === "PATCH" &&
        r.status() === 200,
    );
    await page
      .getByLabel(new RegExp(`Déplacer\\W+${name}\\W+vers`))
      .selectOption(stageKey);
    await saved;
    await page.reload();
    await expect(
      page.getByRole("region", { name: stageLabel }).getByText(name),
    ).toBeVisible();
    expect(
      (await people.root.get(`/api/deals/${deal.id}`)).json<Deal>().stage,
    ).toBe(stageKey);

    // Create.
    const created = unique("Créée");
    await page.goto("/#/deals/create");
    await expect(page.getByRole("dialog")).toBeVisible();
    expect(await noPageScroll()).toBeLessThanOrEqual(0);
    expect(await smallControls("[role=dialog]")).toEqual([]);
    await page.getByLabel("Nom", { exact: false }).first().fill(created);
    await page.getByRole("combobox", { name: /Entreprise/ }).click();
    await page.getByRole("option", { name: companyName }).click();
    await page.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.getByText(created)).toBeVisible();

    // Edit.
    await page.goto(`/#/deals/${deal.id}/show`);
    await expect(page.getByRole("dialog").getByText(name)).toBeVisible();
    expect(await smallControls("[role=dialog]")).toEqual([]);
    await page.getByRole("link", { name: "Éditer" }).click();
    expect(await smallControls("[role=dialog]")).toEqual([]);
    await page.getByLabel("Nom", { exact: false }).first().fill(`${name} bis`);
    await page.getByRole("button", { name: "Enregistrer" }).click();
    await expect(
      page.getByRole("dialog").getByText(`${name} bis`),
    ).toBeVisible();
    expect(
      (await people.root.get(`/api/deals/${deal.id}`)).json<Deal>().name,
    ).toBe(`${name} bis`);
  });
}
