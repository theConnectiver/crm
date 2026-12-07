import { StrictMode } from "react";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { I18nContextProvider, ResourceContextProvider } from "ra-core";

import {
  buildCompany,
  buildContact,
  buildDeal,
  StoryWrapper,
} from "@/test/StoryWrapper";

type Data = Parameters<typeof StoryWrapper>[0]["data"];
import { i18nProvider } from "../providers/commons/i18nProvider";
import { defaultCurrency } from "../root/defaultConfiguration";
import DealList from "./DealList";
import { formatDealAmount } from "./dealUtils";
import { showStageOnBoard } from "./boardStage";

const jsonResponse = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

// The pipeline definition the server would send for /api/meta/*.
const stubPipeline = (stages: { key: string; label: string }[]) => {
  const realFetch = globalThis.fetch;
  vi.stubGlobal(
    "fetch",
    (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = String(input);
      if (url.includes("/api/meta/pipelines"))
        return Promise.resolve(jsonResponse([{ id: 1, key: "sales" }]));
      if (url.includes("/api/meta/stages"))
        return Promise.resolve(
          jsonResponse(
            stages.map((stage, position) => ({
              ...stage,
              id: position + 1,
              pipeline_id: 1,
              position,
            })),
          ),
        );
      return realFetch(input, init);
    },
  );
};

const STAGES = [
  { key: "lead", label: "Piste" },
  { key: "signed", label: "Signée" },
];

const board = (data: object = {}) => (
  <StoryWrapper
    data={
      {
        companies: [buildCompany({ id: 1, name: "Acme" })],
        users: [],
        organizations: [],
        deals: [],
        ...data,
      } as unknown as Data
    }
  >
    <ResourceContextProvider value="deals">
      <I18nContextProvider value={i18nProvider}>
        <DealList />
      </I18nContextProvider>
    </ResourceContextProvider>
  </StoryWrapper>
);

describe("Deal board cards", () => {
  beforeAll(() => {
    page.viewport(1440, 900);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows the owner avatar, the closing date and at most two contact chips with a +N for the rest", async () => {
    // Arrange
    stubPipeline(STAGES);

    // Act
    const screen = await render(
      board({
        users: [{ id: 2, email: "marie.dupont@example.test", role: "user" }],
        contacts: [
          buildContact({ id: 1, first_name: "Ada", last_name: "Lovelace" }),
          buildContact({ id: 2, first_name: "Alan", last_name: "Turing" }),
          buildContact({ id: 3, first_name: "Grace", last_name: "Hopper" }),
        ],
        deals: [
          {
            ...buildDeal({
              id: 1,
              name: "Alpha",
              stage: "lead",
              contact_ids: [1, 2, 3],
              expected_closing_date: "2099-03-05",
            }),
            owner_id: 2,
          },
        ],
      }),
    );

    // Assert
    const column = screen.getByRole("region", { name: "Piste" });
    await expect
      .element(column.getByRole("img", { name: "Marie Dupont" }))
      .toBeVisible();
    await expect.element(column.getByText("5 mars 2099")).toBeVisible();
    await expect.element(column.getByText("Ada Lovelace")).toBeVisible();
    await expect.element(column.getByText("Alan Turing")).toBeVisible();
    await expect.element(column.getByText("+1")).toBeVisible();
    await expect
      .element(column.getByText("Grace Hopper"))
      .not.toBeInTheDocument();
  });

  it("draws a past closing date in another colour than a future one and tells screen readers it is past", async () => {
    // Arrange
    stubPipeline(STAGES);

    // Act
    const screen = await render(
      board({
        deals: [
          buildDeal({
            id: 1,
            name: "Alpha",
            stage: "lead",
            expected_closing_date: "2020-03-05",
          }),
          buildDeal({
            id: 2,
            index: 1,
            name: "Bravo",
            stage: "lead",
            expected_closing_date: "2099-03-05",
          }),
        ],
      }),
    );

    // Assert
    const column = screen.getByRole("region", { name: "Piste" });
    await expect.element(column.getByText("5 mars 2020")).toBeVisible();
    await expect.element(column.getByText("5 mars 2099")).toBeVisible();
    const pastColor = getComputedStyle(
      column.getByText("5 mars 2020").element(),
    ).color;
    const futureColor = getComputedStyle(
      column.getByText("5 mars 2099").element(),
    ).color;
    expect(pastColor).not.toBe(futureColor);
    await expect
      .element(column.getByRole("button", { name: /5 mars 2020.*Passé/ }))
      .toBeVisible();
  });
});

describe("Deal board columns", () => {
  beforeAll(() => {
    page.viewport(1440, 900);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    page.viewport(1440, 900);
  });

  it("shows the stage total in the column header and a named plus link to the creation form", async () => {
    // Arrange
    stubPipeline(STAGES);

    // Act
    const screen = await render(
      board({
        deals: [
          buildDeal({ id: 1, name: "Alpha", stage: "lead", amount: 1000 }),
          buildDeal({
            id: 2,
            index: 1,
            name: "Bravo",
            stage: "lead",
            amount: 2000,
          }),
        ],
      }),
    );

    // Assert
    const column = screen.getByRole("region", { name: "Piste" });
    await expect
      .element(column.getByText(formatDealAmount(3000, defaultCurrency, "fr")))
      .toBeVisible();
    const add = column.getByRole("link", {
      name: "Ajouter une affaire à l'étape Piste",
    });
    await expect.element(add).toBeVisible();
    await expect.element(add).toHaveAttribute("href", "/deals/create");
  });

  it("gives the plus link a 44 px target on a phone", async () => {
    // Arrange
    stubPipeline(STAGES);
    await page.viewport(390, 844);

    // Act
    const screen = await render(
      board({ deals: [buildDeal({ id: 1, name: "Alpha", stage: "lead" })] }),
    );

    // Assert
    const add = screen.getByRole("link", {
      name: "Ajouter une affaire à l'étape Piste",
    });
    await expect.element(add).toBeVisible();
    await expect
      .poll(() => add.element().getBoundingClientRect().height)
      .toBeGreaterThanOrEqual(43.5);
    await expect
      .poll(() => add.element().getBoundingClientRect().width)
      .toBeGreaterThanOrEqual(43.5);
  });

  it("tints the drop area of every column at rest, empty or not", async () => {
    // Arrange
    stubPipeline(STAGES);

    // Act
    const screen = await render(
      board({ deals: [buildDeal({ id: 1, name: "Alpha", stage: "lead" })] }),
    );
    await expect
      .element(screen.getByRole("region", { name: "Signée" }))
      .toBeVisible();

    // Assert
    const column = screen.getByRole("region", { name: "Piste" }).element();
    expect(getComputedStyle(column).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    for (const stage of ["lead", "signed"]) {
      const drop = document.querySelector(
        `[data-rfd-droppable-id="${stage}"]`,
      )!;
      expect(getComputedStyle(drop).backgroundColor).not.toBe(
        "rgba(0, 0, 0, 0)",
      );
    }
    const card = screen
      .getByText("Alpha")
      .element()
      .closest("[data-rfd-draggable-id]")!;
    expect(getComputedStyle(card).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
  });
});

describe("Deal board filter chips", () => {
  beforeAll(() => {
    page.viewport(1440, 900);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const twoCompanies = {
    companies: [
      buildCompany({ id: 1, name: "Acme" }),
      buildCompany({ id: 2, name: "Globex" }),
    ],
    users: [
      { id: 1, email: "jane@example.test", role: "super-admin" },
      { id: 2, email: "marie@example.test", role: "user" },
    ],
    deals: [
      {
        ...buildDeal({ id: 1, name: "Alpha", stage: "lead", company_id: 1 }),
        owner_id: 1,
      },
      {
        ...buildDeal({
          id: 2,
          index: 1,
          name: "Bravo",
          stage: "lead",
          company_id: 2,
        }),
        owner_id: 2,
      },
    ],
  };

  it("filters the board by company from the filter list and clears it by pressing the chosen chip", async () => {
    // Arrange
    stubPipeline(STAGES);
    const screen = await render(board(twoCompanies));
    await expect.element(screen.getByText("Alpha")).toBeVisible();
    await expect.element(screen.getByText("Bravo")).toBeVisible();
    const companySelect = page.getByRole("combobox", { name: "Entreprise" });

    // Act
    await companySelect.selectOptions("Globex");

    // Assert
    await expect.element(screen.getByText("Alpha")).not.toBeInTheDocument();
    await expect.element(screen.getByText("Bravo")).toBeVisible();
    const globex = page.getByRole("button", { name: "Globex", exact: true });
    await expect.element(globex).toHaveAttribute("aria-pressed", "true");

    await globex.click();

    await expect.element(screen.getByText("Alpha")).toBeVisible();
    await expect.element(screen.getByText("Bravo")).toBeVisible();
  });

  it("keeps the chosen company chip when no deal is left, so the filter can still be cleared", async () => {
    // Arrange
    stubPipeline(STAGES);
    const screen = await render(board(twoCompanies));
    await expect.element(screen.getByText("Alpha")).toBeVisible();

    // Act: Acme keeps Alpha (owner Jane); Marie owns no deal of Acme.
    await page
      .getByRole("combobox", { name: "Entreprise" })
      .selectOptions("Acme");
    await page.getByRole("button", { name: "Marie", exact: true }).click();

    // Assert
    await expect
      .element(screen.getByText("Aucune affaire ne correspond à ces filtres."))
      .toBeVisible();
    const acme = page.getByRole("button", { name: "Acme", exact: true });
    await expect.element(acme).toHaveAttribute("aria-pressed", "true");

    await acme.click();

    await expect.element(screen.getByText("Bravo")).toBeVisible();
  });

  it.each([430, 390, 360])(
    "gives every chip a 44 px target and no sideways scroll at %i px",
    async (width) => {
      // Arrange
      stubPipeline(STAGES);
      await page.viewport(width, 844);

      // Act
      const screen = await render(board(twoCompanies));
      await expect.element(screen.getByText("Alpha")).toBeVisible();

      // Assert
      const targets = [
        page.getByRole("button", { name: "Jane", exact: true }),
        page.getByRole("button", { name: "Marie", exact: true }),
        page.getByRole("combobox", { name: "Entreprise" }),
      ];
      for (const target of targets) {
        await expect
          .poll(() => target.element().getBoundingClientRect().height)
          .toBeGreaterThanOrEqual(43.5);
      }
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
      await page.viewport(1440, 900);
    },
  );
});

describe("Deal board on a phone", () => {
  afterEach(async () => {
    vi.unstubAllGlobals();
    await page.viewport(1440, 900);
  });

  const threeDeals = () =>
    board({
      deals: [
        buildDeal({ id: 1, name: "Alpha", stage: "lead" }),
        buildDeal({ id: 2, index: 1, name: "Bravo", stage: "lead" }),
        buildDeal({ id: 3, name: "Charlie", stage: "signed" }),
      ],
    });

  it("shows one tab per stage with its counter and only the chosen stage at a time", async () => {
    // Arrange
    stubPipeline(STAGES);
    await page.viewport(390, 844);

    // Act
    const screen = await render(threeDeals());

    // Assert
    await expect
      .element(screen.getByRole("tab", { name: /^Piste\W*2$/ }))
      .toHaveAttribute("aria-selected", "true");
    await expect
      .element(screen.getByRole("tab", { name: /^Signée\W*1$/ }))
      .toHaveAttribute("aria-selected", "false");
    await expect.element(screen.getByText("Alpha")).toBeVisible();
    await expect.element(screen.getByText("Charlie")).not.toBeInTheDocument();

    await screen.getByRole("tab", { name: /^Signée/ }).click();

    await expect.element(screen.getByText("Charlie")).toBeVisible();
    await expect.element(screen.getByText("Alpha")).not.toBeInTheDocument();
  });

  it("opens on the stage of the deal just created so the new deal is in view", async () => {
    // Arrange
    stubPipeline(STAGES);
    await page.viewport(390, 844);
    showStageOnBoard("signed");

    // Act
    const screen = await render(threeDeals());

    // Assert
    await expect
      .element(screen.getByRole("tab", { name: /^Signée/ }))
      .toHaveAttribute("aria-selected", "true");
    await expect.element(screen.getByText("Charlie")).toBeVisible();
    await expect.element(screen.getByText("Alpha")).not.toBeInTheDocument();
  });

  it("opens on the created deal's stage when rendered inside StrictMode", async () => {
    // Arrange
    stubPipeline(STAGES);
    await page.viewport(390, 844);
    showStageOnBoard("signed");

    // Act
    const screen = await render(<StrictMode>{threeDeals()}</StrictMode>);

    // Assert
    await expect
      .element(screen.getByRole("tab", { name: /^Signée/ }))
      .toHaveAttribute("aria-selected", "true");
    await expect.element(screen.getByText("Charlie")).toBeVisible();
  });

  it("keeps the stage tabs stuck while the page scrolls", async () => {
    // Arrange
    stubPipeline(STAGES);
    await page.viewport(390, 844);

    // Act
    const screen = await render(threeDeals());
    await expect.element(screen.getByRole("tablist")).toBeVisible();

    // Assert
    const stuck = screen.getByRole("tablist").element().parentElement!;
    expect(getComputedStyle(stuck).position).toBe("sticky");
  });

  it.each([430, 390, 360])(
    "gives the tabs and the stage menu a 44 px target and no sideways scroll at %i px",
    async (width) => {
      // Arrange
      stubPipeline(STAGES);
      await page.viewport(width, 844);

      // Act
      const screen = await render(threeDeals());
      await expect.element(screen.getByText("Alpha")).toBeVisible();

      // Assert
      const targets = [
        screen.getByRole("tab", { name: /^Piste/ }),
        screen.getByRole("tab", { name: /^Signée/ }),
        screen.getByRole("combobox", { name: /Déplacer « Alpha »/ }),
      ];
      for (const target of targets) {
        await expect
          .poll(() => target.element().getBoundingClientRect().height)
          .toBeGreaterThanOrEqual(43.5);
      }
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
    },
  );

  it("keeps every column side by side without tabs on a computer", async () => {
    // Arrange
    stubPipeline(STAGES);
    await page.viewport(1440, 900);

    // Act
    const screen = await render(threeDeals());

    // Assert
    await expect
      .element(screen.getByRole("region", { name: "Piste" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("region", { name: "Signée" }))
      .toBeVisible();
    await expect.element(screen.getByRole("tablist")).not.toBeInTheDocument();
  });
});
