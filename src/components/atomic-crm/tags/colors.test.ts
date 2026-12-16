import {
  colors,
  contrastRatio,
  DEFAULT_TAG_COLOR,
  getTagTextColor,
  tagPalette,
} from "./colors";

describe("tag palette", () => {
  it("offers distinct light and dark colours written as lowercase 6-digit hex", () => {
    expect(tagPalette.light.length).toBeGreaterThan(0);
    expect(tagPalette.dark.length).toBeGreaterThan(0);
    expect(colors).toEqual([...tagPalette.light, ...tagPalette.dark]);
    expect(colors.every((color) => /^#[0-9a-f]{6}$/.test(color))).toBe(true);
    expect(new Set(colors).size).toBe(colors.length);
  });

  it("picks black or white text reaching at least 4.5:1 on every colour", () => {
    for (const color of colors) {
      const textColor = getTagTextColor(color);
      expect(contrastRatio(textColor, color)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("starts a new tag on a colour of the palette", () => {
    expect(colors).toContain(DEFAULT_TAG_COLOR);
  });
});
