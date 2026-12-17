import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";
import { ResourceContextProvider } from "ra-core";
import cloneDeep from "lodash/cloneDeep";

import { createDataProvider } from "../providers/fakerest";
import {
  buildCompany,
  buildDeal,
  createCrmDb,
  StoryWrapper,
} from "@/test/StoryWrapper";
import type { Deal } from "../types";
import DealList from "./DealList";

const jsonResponse = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

// The two-stage pipeline the server would send for /api/meta/*.
const STAGES = [
  { key: "lead", label: "Piste" },
  { key: "signed", label: "Signée" },
];

const stubPipeline = () => {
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
            STAGES.map((stage, position) => ({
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

// Replaces IntersectionObserver so the test decides when a sentinel is seen:
// the observers still watching a target are the live ones.
class FakeIntersectionObserver {
  static live: FakeIntersectionObserver[] = [];
  targets = new Set<Element>();
  root = null;
  rootMargin = "";
  thresholds = [];
  constructor(readonly callback: IntersectionObserverCallback) {
    FakeIntersectionObserver.live.push(this);
  }
  observe(target: Element) {
    this.targets.add(target);
  }
  unobserve(target: Element) {
    this.targets.delete(target);
  }
  disconnect() {
    this.targets.clear();
  }
  takeRecords() {
    return [];
  }
}

// Scrolls a column to its end: its sentinel is reported as visible.
const scrollToEnd = (column: HTMLElement) => {
  for (const observer of FakeIntersectionObserver.live)
    for (const target of observer.targets)
      if (column.contains(target))
        observer.callback(
          [
            {
              isIntersecting: true,
              target,
            } as unknown as IntersectionObserverEntry,
          ],
          observer as unknown as IntersectionObserver,
        );
};

const leadDeals = (count: number): Deal[] =>
  Array.from({ length: count }, (_, i) =>
    buildDeal({
      id: i + 1,
      index: i,
      name: `Lead ${String(i + 1).padStart(4, "0")}`,
      stage: "lead",
    }),
  );

type ListCall = { stage: unknown; page: number; perPage: number };
type UpdateCall = { id: unknown; data: Record<string, unknown> };

// The board with a spy on every list and update request the page makes.
const renderBoard = async (deals: Deal[], companies = [buildCompany()]) => {
  const listCalls: ListCall[] = [];
  const updateCalls: UpdateCall[] = [];
  const base = createDataProvider({
    db: createCrmDb(
      cloneDeep({
        companies,
        deals,
        users: [{ id: 1, email: "jane@example.test", role: "super-admin" }],
      }),
    ),
    silent: true,
    latency: 0,
  });
  const dataProvider = {
    ...base,
    getList: (resource: string, params: Parameters<typeof base.getList>[1]) => {
      if (resource === "deals")
        listCalls.push({
          stage: (params.filter as { stage?: unknown }).stage,
          page: params.pagination?.page ?? 1,
          perPage: params.pagination?.perPage ?? 0,
        });
      return base.getList(resource, params);
    },
    update: (resource: string, params: Parameters<typeof base.update>[1]) => {
      if (resource === "deals")
        updateCalls.push({ id: params.id, data: params.data });
      return base.update(resource, params);
    },
  };
  const screen = await render(
    <StoryWrapper dataProvider={dataProvider}>
      <ResourceContextProvider value="deals">
        <DealList />
      </ResourceContextProvider>
    </StoryWrapper>,
  );
  return { screen, listCalls, updateCalls };
};

type BoardScreen = Awaited<ReturnType<typeof renderBoard>>["screen"];

// The column once it is on screen: the board loads after the first render.
const columnOf = async (screen: BoardScreen, name: string) => {
  const locator = screen.getByRole("region", { name });
  await expect.element(locator).toBeVisible();
  return locator.element() as HTMLElement;
};

const cardsIn = (column: HTMLElement) =>
  Array.from(column.querySelectorAll("[data-rfd-draggable-id]")).map(
    (card) => card.textContent?.match(/Lead \d{4}/)?.[0] ?? "",
  );

describe("Deal board column paging", () => {
  beforeAll(() => {
    page.viewport(1440, 900);
  });
  beforeEach(() => {
    FakeIntersectionObserver.live = [];
    vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
    stubPipeline();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("requests one page of 25 cards per column on first render, never the whole board", async () => {
    // Arrange
    const deals = [...leadDeals(1000)];

    // Act
    const { screen, listCalls } = await renderBoard(deals);

    // Assert
    const column = screen.getByRole("region", { name: "Piste" });
    await expect
      .poll(() => cardsIn(column.element() as HTMLElement).length)
      .toBe(25);
    const cardRequests = listCalls.filter((call) => call.stage !== undefined);
    expect(cardRequests.length).toBeGreaterThan(0);
    expect(cardRequests.every((call) => call.perPage === 25)).toBe(true);
    expect(cardRequests.filter((call) => call.stage === "lead")).toHaveLength(
      1,
    );
  });

  it("loads the next page when a column is scrolled to its end, with no card shown twice", async () => {
    // Arrange
    const { screen } = await renderBoard(leadDeals(60));
    const column = await columnOf(screen, "Piste");
    await expect.poll(() => cardsIn(column).length).toBe(25);

    // Act
    scrollToEnd(column);

    // Assert
    await expect.poll(() => cardsIn(column).length).toBe(50);
    scrollToEnd(column);
    await expect.poll(() => cardsIn(column).length).toBe(60);
    const names = cardsIn(column);
    expect(new Set(names).size).toBe(60);
    expect(names[0]).toBe("Lead 0001");
    expect(names[59]).toBe("Lead 0060");
  });

  it("shows the column amount only once every card of the column is loaded, and it is their sum", async () => {
    // Arrange: 60 cards of 1000 each, 25 per page.
    const { screen } = await renderBoard(leadDeals(60));
    const column = await columnOf(screen, "Piste");
    const header = column.querySelector("header")!;
    const amountSymbol = /[€$£]|EUR|USD/;
    await expect.poll(() => cardsIn(column).length).toBe(25);

    // Assert: with cards still to load, the header shows the count but no amount.
    expect(header.textContent).toContain("60");
    expect(header.textContent).not.toMatch(amountSymbol);

    // Act: load the remaining pages.
    scrollToEnd(column);
    await expect.poll(() => cardsIn(column).length).toBe(50);
    expect(header.textContent).not.toMatch(amountSymbol);
    scrollToEnd(column);
    await expect.poll(() => cardsIn(column).length).toBe(60);

    // Assert: the amount appears and equals the sum of the 60 cards (60 000).
    await expect.poll(() => header.textContent).toMatch(amountSymbol);
    expect(header.textContent!.replace(/\s/g, "")).toMatch(/60(\.0+)?(k|K)/);
  });

  it("makes no extra request for a column with fewer cards than a page", async () => {
    // Arrange
    const { screen, listCalls } = await renderBoard(leadDeals(3));
    const column = await columnOf(screen, "Piste");
    await expect.poll(() => cardsIn(column).length).toBe(3);

    // Act
    scrollToEnd(column);

    // Assert
    await expect
      .poll(() => column.querySelector('[data-slot="deal-column-sentinel"]'))
      .toBeNull();
    expect(listCalls.filter((call) => call.stage === "lead")).toHaveLength(1);
    expect(cardsIn(column)).toHaveLength(3);
  });

  it("saves the new stage and index of a card moved to another stage with the keyboard", async () => {
    // Arrange
    const { screen, updateCalls } = await renderBoard(leadDeals(60));
    const piste = await columnOf(screen, "Piste");
    const card = piste.querySelector<HTMLElement>(
      '[data-rfd-draggable-id="1"]',
    )!;
    await expect.poll(() => cardsIn(piste).length).toBe(25);

    // Act
    card.focus();
    await userEvent.keyboard(" ");
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.keyboard(" ");

    // Assert
    await expect
      .element(
        screen.getByRole("region", { name: "Signée" }).getByText("Lead 0001"),
      )
      .toBeVisible();
    expect(updateCalls).toContainEqual({
      id: 1,
      data: { index: 0, stage: "signed" },
    });
  });

  it("saves the index of a card dropped between two cards of a non-empty column", async () => {
    // Arrange
    const signed = [101, 102, 103].map((id, i) =>
      buildDeal({
        id,
        index: i,
        name: `Signed ${i + 1}`,
        stage: "signed",
      }),
    );
    const { screen, updateCalls } = await renderBoard([
      ...leadDeals(3),
      ...signed,
    ]);
    const piste = await columnOf(screen, "Piste");
    const card = piste.querySelector<HTMLElement>(
      '[data-rfd-draggable-id="1"]',
    )!;
    await expect.poll(() => cardsIn(piste).length).toBe(3);

    // Act: lift, move to the next column, one card down, drop.
    card.focus();
    await userEvent.keyboard(" ");
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.keyboard("{ArrowDown}");
    await userEvent.keyboard(" ");

    // Assert: the card sits right after "Signed 1" and before "Signed 2".
    await expect.poll(() => updateCalls.length).toBeGreaterThan(0);
    const moved = updateCalls.find((call) => call.id === 1)!;
    expect(moved.data.stage).toBe("signed");
    expect(moved.data.index).toBe(1);
  });

  it("shows a deal whose stage is not a column in the first column", async () => {
    // Arrange
    const deals = [
      ...leadDeals(2),
      buildDeal({ id: 900, index: 5, name: "Lead Stray", stage: "ghost" }),
    ];

    // Act
    const { screen } = await renderBoard(deals);

    // Assert
    const column = await columnOf(screen, "Piste");
    await expect
      .element(
        screen.getByRole("region", { name: "Piste" }).getByText("Lead Stray"),
      )
      .toBeVisible();
    await expect.poll(() => cardsIn(column).length).toBe(3);
  });

  it("offers the company chip of a deal that is not loaded yet", async () => {
    // Arrange: the only deal of Globex sits past the first page of its column.
    const deals = leadDeals(40).map((deal) =>
      deal.id === 40 ? { ...deal, company_id: 2 } : deal,
    );

    // Act
    const { screen } = await renderBoard(deals, [
      buildCompany({ id: 1, name: "Acme", nb_deals: 39 }),
      buildCompany({ id: 2, name: "Globex", nb_deals: 1 }),
    ]);

    // Assert
    await expect
      .element(screen.getByRole("button", { name: "Globex" }))
      .toBeVisible();
  });
  it("does not offer a company chip for a company without deals", async () => {
    // Arrange: Initech has no deal at all.
    const deals = leadDeals(3).map((deal) => ({ ...deal, company_id: 1 }));

    // Act
    const { screen } = await renderBoard(deals, [
      buildCompany({ id: 1, name: "Acme", nb_deals: 3 }),
      buildCompany({ id: 3, name: "Initech", nb_deals: 0 }),
    ]);

    // Assert
    await expect
      .element(screen.getByRole("button", { name: "Acme" }))
      .toBeVisible();
    expect(screen.getByRole("button", { name: "Initech" }).query()).toBeNull();
  });
});
