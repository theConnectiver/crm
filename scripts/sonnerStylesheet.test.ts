import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { disableSonnerStyleInjection } from "./sonnerStylesheet.ts";

const sonnerSource = () =>
  readFileSync(
    new URL("../node_modules/sonner/dist/index.mjs", import.meta.url),
    "utf8",
  );

/** Runs the package's own CSS injection against a fake document and counts appended nodes. */
const appendedNodes = (code: string) => {
  const start = code.indexOf("function __insertCSS");
  const end = code.indexOf("import React", start);
  const appended: unknown[] = [];
  const style = { appendChild: () => undefined };
  const head = { appendChild: (node: unknown) => appended.push(node) };
  const document = {
    head,
    createElement: () => style,
    createTextNode: () => ({}),
  };
  new Function(
    "document",
    `${code.slice(start, end)}; __insertCSS("a{color:red}");`,
  )(document);
  return appended.length;
};

describe("Sonner style injection under the CSP", () => {
  it("appends a style element to the page before the patch", () => {
    expect(appendedNodes(sonnerSource())).toBe(1);
  });

  it("appends nothing once patched, so the nonce-only CSP is never violated", () => {
    expect(appendedNodes(disableSonnerStyleInjection(sonnerSource()))).toBe(0);
  });

  it("fails loudly when a Sonner upgrade changes the injection helper", () => {
    expect(() => disableSonnerStyleInjection("export const x = 1;")).toThrow(
      /__insertCSS/,
    );
  });
});
