import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { ListContextProvider, type ListControllerResult } from "ra-core";

import { StoryWrapper } from "@/test/StoryWrapper";
import { ContactListFilter } from "./ContactListFilter";

const LONG_TAG_NAME =
  "Étiquette client grand compte international stratégique 2026";

describe("ContactListFilter tag chips", () => {
  beforeAll(() => {
    page.viewport(1440, 900);
  });

  it("truncates a 60-character tag name inside the w-52 sidebar and keeps the full name as a tooltip", async () => {
    expect(LONG_TAG_NAME).toHaveLength(60);

    const list = {
      filterValues: {},
      setFilters: () => {},
    } as unknown as ListControllerResult;

    await render(
      <StoryWrapper
        data={{
          tags: [{ id: 1, name: LONG_TAG_NAME, color: "#99c1de" }],
        }}
      >
        <ListContextProvider value={list}>
          <ContactListFilter />
        </ListContextProvider>
      </StoryWrapper>,
    );

    const chip = page.getByTitle(LONG_TAG_NAME);
    await expect.element(chip).toBeVisible();

    const element = chip.element() as HTMLElement;
    expect(element.className).toContain("truncate");
    expect(element.className).toContain("max-w-full");
    expect(element.getAttribute("title")).toBe(LONG_TAG_NAME);

    const label = element.querySelector("span")!;
    expect(label.className).toContain("truncate");
    expect(label.scrollWidth).toBeGreaterThan(label.clientWidth);

    const aside = element.closest("aside")!;
    expect(aside).not.toBeNull();
    expect(aside.scrollWidth).toBeLessThanOrEqual(aside.clientWidth);
  });

  it("lists all 25 tags and filters them locally by typing", async () => {
    const tags = Array.from({ length: 25 }, (_, index) => ({
      id: index + 1,
      name: `Tag ${String(index + 1).padStart(2, "0")}`,
      color: "#99c1de",
    }));
    const list = {
      filterValues: {},
      setFilters: () => {},
    } as unknown as ListControllerResult;

    await render(
      <StoryWrapper data={{ tags }}>
        <ListContextProvider value={list}>
          <ContactListFilter />
        </ListContextProvider>
      </StoryWrapper>,
    );

    await expect.element(page.getByTitle("Tag 25")).toBeInTheDocument();
    await page.getByRole("searchbox").fill("Tag 2");

    await expect.element(page.getByTitle("Tag 21")).toBeInTheDocument();
    await expect.element(page.getByTitle("Tag 05")).not.toBeInTheDocument();
  });

  it.each([
    { total: 1000, returned: 3, visible: true },
    { total: 3, returned: 3, visible: false },
  ])(
    "shows the refine-search hint only when total exceeds returned ($total/$returned)",
    async ({ total, visible }) => {
      const tags = [1, 2, 3].map((id) => ({
        id,
        name: `Tag ${id}`,
        color: "#99c1de",
      }));
      const list = {
        filterValues: {},
        setFilters: () => {},
      } as unknown as ListControllerResult;

      await render(
        <StoryWrapper
          data={{ tags }}
          dataProvider={{
            getList: (async () => ({ data: tags, total })) as never,
          }}
        >
          <ListContextProvider value={list}>
            <ContactListFilter />
          </ListContextProvider>
        </StoryWrapper>,
      );

      await expect.element(page.getByTitle("Tag 3")).toBeInTheDocument();
      const hint = page.getByRole("status").getByText(/Type to refine/);
      if (visible) {
        await expect.element(hint).toBeVisible();
      } else {
        await expect.element(hint).not.toBeInTheDocument();
      }
    },
  );
});
