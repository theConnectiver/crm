const lightColors = [
  "#eddcd2",
  "#fff1e6",
  "#fde2e4",
  "#fad2e1",
  "#c5dedd",
  "#dbe7e4",
  "#f0efeb",
  "#d6e2e9",
  "#bcd4e6",
  "#99c1de",
] as const;

const darkColors = [
  "#5b3a29",
  "#6b4e1f",
  "#7f1d3a",
  "#831843",
  "#14532d",
  "#1f3d36",
  "#3f3f46",
  "#1e3a5f",
  "#1e40af",
  "#1d4ed8",
] as const;

/**
 * The tag colours offered in the form, split by tone. Each chip computes its
 * own black or white text so the name stays readable in either theme.
 */
export const tagPalette = {
  light: lightColors,
  dark: darkColors,
} as const;

/** Every tag colour, light tones first so existing tags keep their position. */
export const colors: string[] = [...tagPalette.light, ...tagPalette.dark];

export const lightTagColors: string[] = [...tagPalette.light];
export const darkTagColors: string[] = [...tagPalette.dark];

/** The colour a new tag starts with: the first swatch of the palette. */
export const DEFAULT_TAG_COLOR: string = tagPalette.light[0];

const hexChannels = (color: string): [number, number, number] | null => {
  const value = color.trim().replace(/^#/, "");
  const expanded =
    value.length === 3
      ? [...value].map((digit) => digit + digit).join("")
      : value;

  if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(expanded)) return null;

  const number = parseInt(expanded.slice(0, 6), 16);
  return [(number >> 16) & 255, (number >> 8) & 255, number & 255];
};

const channelLuminance = (value: number) => {
  const channel = value / 255;
  return channel <= 0.03928
    ? channel / 12.92
    : ((channel + 0.055) / 1.055) ** 2.4;
};

/**
 * WCAG relative luminance of a hex colour. Unknown values are treated as black
 * so a legacy named colour still renders instead of crashing the tag list.
 */
export const relativeLuminance = (color: string): number => {
  const channels = hexChannels(color);
  if (!channels) return 0;

  const [red, green, blue] = channels.map(channelLuminance);
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};

/** WCAG contrast ratio between two colours, from 1:1 to 21:1. */
export const contrastRatio = (
  foreground: string,
  background: string,
): number => {
  const [lighter, darker] = [
    relativeLuminance(foreground),
    relativeLuminance(background),
  ].sort((a, b) => b - a);

  return (lighter + 0.05) / (darker + 0.05);
};

const BLACK = "#000000";
const WHITE = "#ffffff";

/**
 * Black or white, whichever contrasts most with the background. The worst case
 * is 4.58:1, above the WCAG AA 4.5:1 floor, for any background colour. A
 * missing or empty colour is read as the default tag colour.
 */
export const getTagTextColor = (background?: string | null): string => {
  const base = background?.trim() || DEFAULT_TAG_COLOR;
  return contrastRatio(BLACK, base) >= contrastRatio(WHITE, base)
    ? BLACK
    : WHITE;
};

/** The background of a tag chip: its colour, or the default when it has none. */
export const getTagBackgroundColor = (color?: string | null): string =>
  color?.trim() || DEFAULT_TAG_COLOR;
