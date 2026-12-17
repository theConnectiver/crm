import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { ResourceContextProvider } from "ra-core";

import { buildCompany, StoryWrapper } from "@/test/StoryWrapper";
import { CompanyList } from "./CompanyList";

import { COMPANY_LOADING_ROWS, COMPANY_ROW_HEIGHT } from "../misc/rowHeights";

const renderList = (
  props: Omit<React.ComponentProps<typeof StoryWrapper>, "children">,
) =>
  render(
    <StoryWrapper {...props}>
      <ResourceContextProvider value="companies">
        <CompanyList />
      </ResourceContextProvider>
    </StoryWrapper>,
  );

const skeleton = () => document.querySelector('[data-slot="skeleton"]');

describe("Company list states", () => {
  beforeAll(() => {
    page.viewport(1440, 900);
  });

  it("invites to create the first company when there is none", async () => {
    const screen = await renderList({ data: { companies: [] } });

    await expect
      .element(screen.getByRole("heading", { name: "No companies found" }))
      .toBeVisible();
    await expect
      .element(screen.getByText("It seems your company list is empty."))
      .toBeVisible();
    await expect
      .element(screen.getByRole("link", { name: /Create Company/ }))
      .toBeVisible();
  });

  it("shows the error and loads the companies when Try again is pressed", async () => {
    let isFailing = true;
    const screen = await renderList({
      data: { companies: [buildCompany({ id: 1, name: "Acme" })] },
      dataProvider: {
        getList: async (resource) => {
          if (resource === "companies" && isFailing) {
            throw new Error("Server down");
          }
          const data =
            resource === "companies"
              ? [buildCompany({ id: 1, name: "Acme" })]
              : [];
          return { data, total: data.length } as never;
        },
      },
    });

    await expect
      .element(screen.getByText("Cannot load the data"))
      .toBeVisible();
    isFailing = false;
    await screen.getByRole("button", { name: "Try again" }).click();

    await expect
      .element(screen.getByRole("link", { name: /Acme/ }))
      .toBeVisible();
    await expect
      .element(screen.getByText("Cannot load the data"))
      .not.toBeInTheDocument();
  });

  it("reserves while loading the same row height as the loaded list", async () => {
    const screen = await renderList({
      data: { companies: [buildCompany({ id: 1, name: "Acme" })] },
    });
    await expect
      .element(screen.getByRole("link", { name: /Acme/ }))
      .toBeVisible();

    const row = document.querySelector("tbody tr")!;

    expect(row.getBoundingClientRect().height).toBe(COMPANY_ROW_HEIGHT);
    expect(COMPANY_LOADING_ROWS).toBeGreaterThan(1);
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
