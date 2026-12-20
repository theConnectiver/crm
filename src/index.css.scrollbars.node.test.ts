import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./index.css", import.meta.url), "utf8");

describe("global scrollbar hiding", () => {
  it("hides scrollbars on every element without disabling overflow", () => {
    expect(css).toMatch(/\*\s*\{[^}]*scrollbar-width:\s*none/);
    expect(css).toMatch(/\*::-webkit-scrollbar\s*\{\s*display:\s*none/);
    expect(css).not.toMatch(/scrollbar-width:\s*none[^}]*overflow:\s*hidden/);
  });
});
