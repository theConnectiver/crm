import { colors, DEFAULT_TAG_COLOR } from "./colors";

const channel = (hex: string, start: number) => {
  const value = parseInt(hex.slice(start, start + 2), 16) / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
};

const luminance = (hex: string) =>
  0.2126 * channel(hex, 1) +
  0.7152 * channel(hex, 3) +
  0.0722 * channel(hex, 5);

describe("tag palette", () => {
  it("offers distinct colours written as lowercase 6-digit hex", () => {
    expect(colors.every((color) => /^#[0-9a-f]{6}$/.test(color))).toBe(true);
    expect(new Set(colors).size).toBe(colors.length);
  });

  it("keeps the black chip text readable (contrast of at least 4.5:1) on every colour", () => {
    for (const color of colors) {
      expect((luminance(color) + 0.05) / 0.05).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("starts a new tag on a colour of the palette", () => {
    expect(colors).toContain(DEFAULT_TAG_COLOR);
  });
});
