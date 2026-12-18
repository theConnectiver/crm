import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { ListContextProvider, type ListControllerResult } from "ra-core";

import { StoryWrapper } from "@/test/StoryWrapper";
import {
  ContactListFilter,
  ContactListFilterSummary,
} from "./ContactListFilter";
import { getLastSeenPresets } from "./lastSeenPresets";

const LONG_TAG_NAME =
  "Étiquette client grand compte international stratégique 2026";

describe("ContactListFilter tag chips", () => {
  beforeAll(() => {
    page.viewport(1440, 900);
  });

  it("shows a tag that has no colour with its name instead of crashing", async () => {
    const list = {
      filterValues: {},
      setFilters: () => {},
    } as unknown as ListControllerResult;

    await render(
      <StoryWrapper
        data={{
          tags: [
            { id: 1, name: "Sans couleur", color: null as unknown as string },
          ],
        }}
      >
        <ListContextProvider value={list}>
          <ContactListFilter />
        </ListContextProvider>
      </StoryWrapper>,
    );

    await expect.element(page.getByTitle("Sans couleur")).toBeVisible();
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

describe("ContactListFilterSummary on a narrow viewport", () => {
  beforeAll(() => {
    page.viewport(390, 800);
  });

  it("keeps a long active tag chip inside its container and removable", async () => {
    const setFilters = vi.fn();
    const list = {
      filterValues: { "tags@cs": "{1}" },
      setFilters,
    } as unknown as ListControllerResult;

    await render(
      <StoryWrapper
        data={{ tags: [{ id: 1, name: LONG_TAG_NAME, color: "#99c1de" }] }}
      >
        <ListContextProvider value={list}>
          <div id="host" style={{ width: 300 }}>
            <ContactListFilterSummary />
          </div>
        </ListContextProvider>
      </StoryWrapper>,
    );

    const title = page.getByTitle(LONG_TAG_NAME);
    await expect.element(title).toBeVisible();
    const host = document.getElementById("host")!;
    const button = (title.element() as HTMLElement).closest("button")!;
    expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(
      host.getBoundingClientRect().right,
    );
    button.focus();
    button.click();
    expect(setFilters).toHaveBeenCalled();
  });
});

describe("ContactListFilterSummary overflow", () => {
  beforeAll(() => {
    page.viewport(1440, 900);
  });

  const tags = [{ id: 1, name: "Tag 1", color: "#99c1de" }];
  const base = { "tags@cs": "{1}", status: "hot", "nb_tasks@gt": 0 };
  const renderSummary = async (filterValues: Record<string, unknown>) => {
    const setFilters = vi.fn();
    const list = {
      filterValues,
      setFilters,
    } as unknown as ListControllerResult;
    await render(
      <StoryWrapper data={{ tags }}>
        <ListContextProvider value={list}>
          <ContactListFilterSummary />
        </ListContextProvider>
      </StoryWrapper>,
    );
    return setFilters;
  };
  const withToday = { ...getLastSeenPresets()[0].value, ...base };

  it("shows no +N chip while the active chips fit", async () => {
    await renderSummary(base);
    await expect.element(page.getByTitle("Tag 1")).toBeVisible();
    expect(page.getByLabelText("1 more filters").elements()).toHaveLength(0);
  });

  it("collapses chips past the limit into a +N chip and expands on click", async () => {
    await renderSummary(withToday);
    const more = page.getByLabelText("1 more filters");
    await expect.element(more).toHaveTextContent("+1");
    expect(page.getByText("With pending tasks").elements()).toHaveLength(0);

    await more.click();

    await expect.element(page.getByText("With pending tasks")).toBeVisible();
    expect(page.getByLabelText("1 more filters").elements()).toHaveLength(0);
  });

  it("removes the focused chip with Backspace and moves focus to the next chip", async () => {
    const setFilters = await renderSummary(base);
    await expect.element(page.getByTitle("Tag 1")).toBeVisible();
    const chip = (page.getByTitle("Tag 1").element() as HTMLElement).closest(
      "button",
    )!;
    chip.focus();
    chip.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Backspace", bubbles: true }),
    );
    expect(setFilters).toHaveBeenCalledWith({
      status: "hot",
      "nb_tasks@gt": 0,
    });
    expect(document.activeElement).not.toBe(chip);
  });
});
