import {
  expect,
  test,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import {
  actors,
  baseUrl,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";

// The deal board (UI-30), through the page signed in as the super-admin: rich
// cards, the stage "+" with the stage preset, the always-visible drop area, the
// Responsable and Entreprise chips, and the phone widths. Drag and drop of a
// card to another stage is asserted by 11-deals-screen.spec.ts.

test.describe.configure({ mode: "serial" });

type Deal = {
  id: number;
  name: string;
  stage: string;
  owner_id: number | null;
};
type User = { id: number; email: string };

const people = actors();
let context: BrowserContext;
let page: Page;
let companyId: number;
let companyName: string;
let otherCompanyId: number;
let otherCompanyName: string;
let contactName: string;
const contactIds: number[] = [];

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
  companyName = unique("Société deal-board");
  const company = await people.root.post("/api/companies", {
    name: companyName,
  });
  expect(company.status).toBe(201);
  companyId = company.json<{ id: number }>().id;
  otherCompanyName = unique("Autre société");
  const other = await people.root.post("/api/companies", {
    name: otherCompanyName,
  });
  expect(other.status).toBe(201);
  otherCompanyId = other.json<{ id: number }>().id;
  const lastName = unique("Auteur deal-board");
  contactName = `Ada ${lastName}`;
  const contact = await people.root.post("/api/contacts", {
    first_name: "Ada",
    last_name: lastName,
    email_jsonb: [],
  });
  expect(contact.status).toBe(201);
  contactIds.push(contact.json<{ id: number }>().id);
});

test.afterAll(async () => {
  await context.close();
});

const makeDeal = async (
  name: string,
  stage: string,
  extra: Record<string, unknown> = {},
  company = companyId,
): Promise<Deal> => {
  const made = await people.root.post("/api/deals", {
    name,
    company_id: company,
    stage,
    amount: 1000,
    index: 0,
    ...extra,
  });
  expect(made.status).toBe(201);
  return made.json<Deal>();
};

const openBoard = async () => {
  await page.goto("/#/deals");
  await page.reload();
  await expect(page.getByRole("region", { name: "Opportunité" })).toBeVisible();
};

const card = (deal: Deal): Locator =>
  page.locator(`[data-rfd-draggable-id="${deal.id}"]`);

const colorOf = (scope: Locator, text: string) =>
  scope.getByText(text).evaluate((el) => getComputedStyle(el).color);

test("a card shows the owner avatar, the closing date in red when past, and the contact chips", async () => {
  const past = await makeDeal(unique("Échue"), "opportunity", {
    expected_closing_date: "2020-03-05",
    contact_ids: contactIds,
  });
  const future = await makeDeal(unique("Future"), "opportunity", {
    expected_closing_date: "2099-03-05",
  });
  await openBoard();

  await expect(card(past).getByRole("img")).toBeVisible();
  await expect(card(past).getByRole("img")).toHaveAccessibleName(/\S/);
  await expect(card(past).getByText("5 mars 2020")).toBeVisible();
  await expect(card(past).getByText(contactName)).toBeVisible();
  await expect(card(past)).toContainText("Passé");
  await expect(card(future).getByText("5 mars 2099")).toBeVisible();
  await expect(card(future)).not.toContainText("Passé");
  expect(await colorOf(card(past), "5 mars 2020")).not.toBe(
    await colorOf(card(future), "5 mars 2099"),
  );
});

test("the plus of a column opens the creation form with that stage and the deal lands in the column", async () => {
  await openBoard();
  const column = page.getByRole("region", { name: "Gagnée" });
  await expect(column).toBeVisible();
  const name = unique("Depuis plus");

  await column
    .getByRole("link", { name: /Ajouter une affaire à l'étape/ })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByLabel("Nom", { exact: false }).first().fill(name);
  await page.getByRole("combobox", { name: /Entreprise/ }).click();
  await page.getByRole("option", { name: companyName }).click();
  const created = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/deals") &&
      r.request().method() === "POST" &&
      r.status() === 201,
  );
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await created;

  await expect(
    page.getByRole("region", { name: "Gagnée" }).getByText(name),
  ).toBeVisible();
  const list = (
    await people.root.get(`/api/deals?name=${encodeURIComponent(name)}`)
  ).json<Deal[]>();
  expect(list).toHaveLength(1);
  expect(list[0].stage).toBe("won");
});

test("the drop area of a column is tinted at rest", async () => {
  await openBoard();
  const drop = page
    .getByRole("region", { name: "Gagnée" })
    .locator("[data-rfd-droppable-id]");
  await expect(drop).toBeVisible();
  const background = await drop.evaluate(
    (el) => getComputedStyle(el).backgroundColor,
  );
  expect(background).not.toBe("rgba(0, 0, 0, 0)");
});

test("the Entreprise chips filter the board by company and clear on a second press", async () => {
  const mine = await makeDeal(unique("Chez nous"), "opportunity");
  const theirs = await makeDeal(
    unique("Chez eux"),
    "opportunity",
    {},
    otherCompanyId,
  );
  await openBoard();
  await expect(page.getByText(mine.name)).toBeVisible();
  await expect(page.getByText(theirs.name)).toBeVisible();

  const chip = page.getByRole("button", { name: companyName, exact: true });
  await chip.click();

  await expect(chip).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText(mine.name)).toBeVisible();
  await expect(page.getByText(theirs.name)).toHaveCount(0);

  await chip.click();

  await expect(page.getByText(theirs.name)).toBeVisible();
  await expect(page.getByText(otherCompanyName).first()).toBeVisible();
});

test("the Responsable chips filter the board by owner, Moi first, and clear on a second press", async () => {
  const mine = await makeDeal(unique("À moi"), "opportunity");
  const users = (await people.root.get("/api/users")).json<User[]>();
  const other = users.find((user) => user.id !== mine.owner_id)!;
  const theirs = await makeDeal(unique("À un autre"), "opportunity", {
    owner_id: other.id,
  });
  await openBoard();
  await expect(page.getByText(mine.name)).toBeVisible();
  await expect(page.getByText(theirs.name)).toBeVisible();

  const moi = page.getByRole("button", { name: "Moi", exact: true });
  await moi.click();

  await expect(moi).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText(mine.name)).toBeVisible();
  await expect(page.getByText(theirs.name)).toHaveCount(0);

  await moi.click();

  await expect(page.getByText(theirs.name)).toBeVisible();
});

// Every control a finger has to hit is at least 44 px high.
const smallControls = () =>
  page.evaluate(() => {
    const found: string[] = [];
    const selector =
      "button, a[href], input, select, textarea, [role=combobox]";
    document.querySelectorAll(`main ${selector}`).forEach((el) => {
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      if (box.width === 0 || box.height === 0 || style.visibility === "hidden")
        return;
      if (el instanceof HTMLInputElement && el.type === "hidden") return;
      if (el.getAttribute("href") === "#main" || box.height <= 1) return;
      if (box.height < 43.5)
        found.push(
          `${el.tagName} ${el.getAttribute("aria-label") ?? el.textContent?.trim().slice(0, 20) ?? ""} ${Math.round(box.height)}px`,
        );
    });
    return found;
  });

for (const width of [430, 390, 360]) {
  test(`the board at ${width} px: no sideways scroll, 44 px targets, French only`, async () => {
    await page.setViewportSize({ width, height: 780 });
    await openBoard();
    await page.waitForLoadState("networkidle");

    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
    expect(await smallControls()).toEqual([]);
    await expect(
      page
        .getByRole("region", { name: "Opportunité" })
        .getByRole("link", { name: /Ajouter une affaire à l'étape/ }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Moi", exact: true }),
    ).toBeVisible();
    const text = await page.locator("main").innerText();
    expect(text).not.toMatch(/Owner|Company|Add a deal/);
  });
}
