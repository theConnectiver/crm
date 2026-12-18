import { render } from "vitest-browser-react";

import { DEFAULT_TAG_COLOR, getTagBackgroundColor } from "./colors";
import { TagLabel } from "./TagLabel";

const toRgb = (hex: string) => {
  const probe = document.createElement("span");
  probe.style.backgroundColor = hex;
  return probe.style.backgroundColor;
};

describe("TagLabel without a colour", () => {
  it.each([null, undefined, ""])(
    "paints the default background and shows the name when color is %j",
    async (color) => {
      // Arrange + Act
      await render(<TagLabel name="Colorless" color={color} />);

      // Assert
      const chip = document.querySelector<HTMLElement>(
        '[data-slot="tag-label"]',
      )!;
      expect(chip.textContent).toBe("Colorless");
      expect(getComputedStyle(chip).backgroundColor).toBe(
        toRgb(DEFAULT_TAG_COLOR),
      );
    },
  );
});

describe("getTagBackgroundColor", () => {
  it("keeps a set colour and falls back to the default otherwise", () => {
    expect(getTagBackgroundColor("#99c1de")).toBe("#99c1de");
    expect(getTagBackgroundColor(null)).toBe(DEFAULT_TAG_COLOR);
    expect(getTagBackgroundColor("  ")).toBe(DEFAULT_TAG_COLOR);
  });
});
