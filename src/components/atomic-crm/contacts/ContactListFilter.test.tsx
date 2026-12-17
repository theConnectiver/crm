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
});
