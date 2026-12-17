import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { ResourceContextProvider } from "ra-core";

import {
  buildCompany,
  buildContact,
  buildDeal,
  StoryWrapper,
} from "@/test/StoryWrapper";
import DealList from "./DealList";

import { DEAL_CARD_HEIGHT } from "../misc/rowHeights";

const renderList = (
  props: Omit<React.ComponentProps<typeof StoryWrapper>, "children">,
) =>
  render(
    <StoryWrapper {...props}>
      <ResourceContextProvider value="deals">
        <DealList />
      </ResourceContextProvider>
    </StoryWrapper>,
  );

const skeleton = () => document.querySelector('[data-slot="skeleton"]');

describe("Deal list states", () => {
  beforeAll(() => {
    page.viewport(1440, 900);
  });

  it("invites to create the first deal when there is none", async () => {
    const screen = await renderList({
      data: { deals: [], contacts: [buildContact({ id: 1 })] },
    });

    await expect
      .element(screen.getByRole("heading", { name: "No deals found" }))
      .toBeVisible();
    await expect
      .element(screen.getByText("It seems your deal list is empty."))
      .toBeVisible();
    await expect
      .element(screen.getByRole("link", { name: /Create deal/ }))
      .toBeVisible();
  });

  it("shows the error and loads the board when Try again is pressed", async () => {
    let isFailing = true;
    const deal = { ...buildDeal({ id: 1, name: "Big contract" }), owner_id: 1 };
    const screen = await renderList({
      data: { companies: [buildCompany()] },
      dataProvider: {
        getList: async (resource, params) => {
          if (resource === "deals" && isFailing) {
            throw new Error("Server down");
          }
          const isArchivedQuery = params.filter["archived_at@is"] === "notnull";
          const deals = resource === "deals" && !isArchivedQuery ? [deal] : [];
          return { data: deals, total: deals.length } as never;
        },
      },
    });

    await expect
      .element(screen.getByText("Cannot load the data"))
      .toBeVisible();
    isFailing = false;
    await screen.getByRole("button", { name: "Try again" }).click();

    await expect
      .element(screen.getByText("Big contract").first())
      .toBeVisible();
    await expect
      .element(screen.getByText("Cannot load the data"))
      .not.toBeInTheDocument();
  });

  it("reserves while loading the same card height as the loaded board", async () => {
    const deal = { ...buildDeal({ id: 1, name: "Big contract" }), owner_id: 1 };
    const screen = await renderList({
      data: { deals: [deal], companies: [buildCompany()] },
    });
    await expect
      .element(screen.getByText("Big contract").first())
      .toBeVisible();

    const card = screen
      .getByText("Big contract")
      .first()
      .element()
      .closest("div.cursor-pointer")!;

    expect(card.getBoundingClientRect().height).toBe(DEAL_CARD_HEIGHT);
  });

  describe("while loading", () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it("shows no skeleton before 150 ms", async () => {
      await renderList({
        dataProvider: { getList: () => new Promise(() => {}) },
      });

      await vi.advanceTimersByTimeAsync(149);

      expect(skeleton()).toBeNull();
      await vi.advanceTimersByTimeAsync(2);
      await expect.poll(skeleton).not.toBeNull();
    });
  });
});
