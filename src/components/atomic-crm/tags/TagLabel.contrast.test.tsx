import { render } from "vitest-browser-react";

import { tagPalette } from "./colors";
import { TagLabel } from "./TagLabel";

const channel = (value: number) => {
  const normalized = value / 255;
  return normalized <= 0.03928
    ? normalized / 12.92
    : ((normalized + 0.055) / 1.055) ** 2.4;
};

const luminance = (color: string) => {
  const [red, green, blue] = color.match(/[\d.]+/g)!.map(Number);
  return (
    0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue)
  );
};

const contrast = (foreground: string, background: string) => {
  const [lighter, darker] = [
    luminance(foreground),
    luminance(background),
  ].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
};

describe.each([
  { label: "light", palette: tagPalette.light },
  { label: "dark", palette: tagPalette.dark },
])("TagLabel on the $label palette", ({ palette }) => {
  it("renders every tag name with at least 4.5:1 contrast", async () => {
    await render(
      <div>
        {palette.map((color, index) => (
          <TagLabel key={color} name={`Tag ${index}`} color={color} />
        ))}
      </div>,
    );

    const chips = [
      ...document.querySelectorAll<HTMLElement>('[data-slot="tag-label"]'),
    ];

    expect(chips).toHaveLength(palette.length);
    chips.forEach((chip, index) => {
      const style = getComputedStyle(chip);
      expect(chip.textContent).toBe(`Tag ${index}`);
      expect(
        contrast(style.color, style.backgroundColor),
      ).toBeGreaterThanOrEqual(4.5);
    });
  });
});
