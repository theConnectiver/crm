import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { StoryWrapper } from "@/test/StoryWrapper";
import { TagCreateModal } from "./TagCreateModal";
import { colors } from "./colors";

const MIN_TOUCH_TARGET_PX = 44;

describe.each([
  { width: 390, label: "390 px (phone)" },
  { width: 360, label: "360 px (small phone)" },
])("Tag colour swatches at $label", ({ width }) => {
  beforeAll(() => {
    page.viewport(width, 844);
  });

  afterAll(() => {
    page.viewport(1440, 900);
  });

  it("gives each colour swatch a touch target of at least 44 px", async () => {
    const screen = await render(
      <StoryWrapper data={{ tags: [] }}>
        <TagCreateModal open onClose={() => {}} />
      </StoryWrapper>,
    );

    for (let index = 1; index <= colors.length; index++) {
      const locator = screen.getByRole("button", { name: `Color ${index}` });
      await expect.element(locator).toBeVisible();
      const swatch = locator.element() as HTMLElement;
      // Layout size, not getBoundingClientRect: the dialog's open animation scales it.
      expect(swatch.offsetWidth).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET_PX);
      expect(swatch.offsetHeight).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET_PX);
    }
  });

  it("keeps the visible swatch at its 32 px design size", async () => {
    const screen = await render(
      <StoryWrapper data={{ tags: [] }}>
        <TagCreateModal open onClose={() => {}} />
      </StoryWrapper>,
    );

    const swatch = screen
      .getByRole("button", { name: "Color 1" })
      .element() as HTMLElement;
    const dot = swatch.firstElementChild as HTMLElement;
    expect(dot.offsetWidth).toBe(32);
    expect(dot.offsetHeight).toBe(32);
  });
});

describe("Tag colour swatches at desktop width", () => {
  beforeAll(() => {
    page.viewport(1440, 900);
  });

  it("keeps the visible swatch at 32 px at 1440 px", async () => {
    const screen = await render(
      <StoryWrapper data={{ tags: [] }}>
        <TagCreateModal open onClose={() => {}} />
      </StoryWrapper>,
    );

    const locator = screen.getByRole("button", { name: "Color 1" });
    await expect.element(locator).toBeVisible();
    const swatch = locator.element() as HTMLElement;
    const dot = swatch.firstElementChild as HTMLElement;
    expect(dot.offsetWidth).toBe(32);
    expect(dot.offsetHeight).toBe(32);
  });
});
