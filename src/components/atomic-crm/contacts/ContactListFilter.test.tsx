import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { ListContextProvider, type ListControllerResult } from "ra-core";

import { StoryWrapper } from "@/test/StoryWrapper";
import {
  ContactListFilter,
  ContactListFilterSummary,
} from "./ContactListFilter";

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
