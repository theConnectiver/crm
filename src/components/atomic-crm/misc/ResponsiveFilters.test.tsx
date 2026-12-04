import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { ListContextProvider, type ListControllerResult } from "ra-core";

import { StoryWrapper } from "@/test/StoryWrapper";
import { ResponsiveFilters } from "./ResponsiveFilters";

// The filter sheet keeps the full-screen sizing it had before the UI-05 form
// sheets were bounded: only FormDrawer is bounded, not the shared Sheet.

describe("ResponsiveFilters sheet on a phone", () => {
  beforeAll(() => {
    page.viewport(390, 844);
  });

  it("fills the viewport height with a 16 px padding all around", async () => {
    const list = {
      filterValues: {},
      setFilters: () => {},
    } as unknown as ListControllerResult;
    const screen = await render(
      <StoryWrapper>
        <ListContextProvider value={list}>
          <ResponsiveFilters>
            <p>Filtre</p>
          </ResponsiveFilters>
        </ListContextProvider>
      </StoryWrapper>,
    );
    await screen.getByRole("button", { name: "Add filter" }).click();

    const sheet = document.querySelector<HTMLElement>(
      "[data-slot=sheet-content]",
    )!;
    await expect.poll(() => sheet.getBoundingClientRect().height).toBe(844);
    const style = getComputedStyle(sheet);
    expect(style.paddingTop).toBe("16px");
    expect(style.paddingBottom).toBe("16px");
    expect(style.borderTopLeftRadius).toBe("0px");
  });
});
