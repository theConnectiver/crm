import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Guards the design tokens in src/index.css: fails when a key colour pair
// drops below its WCAG 2.2 AA threshold in light or dark mode.

const css = readFileSync(new URL("./index.css", import.meta.url), "utf8");

const readBlock = (selector: string): Map<string, string> => {
  const start = css.indexOf(`\n${selector} {`);
  const end = css.indexOf("\n}", start);
  const tokens = new Map<string, string>();
  for (const [, name, value] of css
    .slice(start, end)
    .matchAll(/^\s*--([\w-]+):\s*([^;]+);/gm)) {
    tokens.set(name, value.trim());
  }
  return tokens;
};

const light = readBlock(":root");
const dark = new Map([...light, ...readBlock(".dark")]);

const resolve = (tokens: Map<string, string>, name: string): string => {
  const value = tokens.get(name);
  if (value === undefined) throw new Error(`Missing token --${name}`);
  const ref = value.match(/^var\(--([\w-]+)\)$/);
  return ref ? resolve(tokens, ref[1]) : value;
};

const channel = (v: number) => {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

const luminance = (hex: string): number => {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error(`Not a #RRGGBB: ${hex}`);
  const n = parseInt(hex.slice(1), 16);
  return (
    0.2126 * channel(n >> 16) +
    0.7152 * channel((n >> 8) & 255) +
    0.0722 * channel(n & 255)
  );
};

const contrast = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

// [foreground token, background token, minimum ratio]
const PAIRS: Array<[string, string, number]> = [
  ["fg", "bg", 4.5],
  ["mu", "bg", 4.5],
  ["mu", "canvas", 4.5],
  ["brand", "bg", 4.5],
  ["bd-control", "bg", 3],
  ["brand-foreground", "brand", 4.5],
  ["ok", "bg", 4.5],
  ["er", "bg", 4.5],
  ["lk", "info-soft", 4.5],
  ["ok", "ok-soft", 4.5],
  ["wn", "wn-soft", 4.5],
  ["er", "er-soft", 4.5],
];

describe.each([
  ["light", light],
  ["dark", dark],
])("%s theme contrast", (_mode, tokens) => {
  it.each(PAIRS)("--%s on --%s reaches %s:1", (fg, bg, min) => {
    const ratio = contrast(resolve(tokens, fg), resolve(tokens, bg));
    expect(ratio).toBeGreaterThanOrEqual(min);
  });

  it("points --input at the control edge, not the separator", () => {
    expect(resolve(tokens, "input")).toBe(resolve(tokens, "bd-control"));
    expect(resolve(tokens, "border")).toBe(resolve(tokens, "bd"));
  });
});
