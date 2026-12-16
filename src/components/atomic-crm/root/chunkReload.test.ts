import {
  clearChunkReloadFlag,
  isChunkLoadError,
  reloadOnceForChunkError,
} from "./chunkReload";
import { lazyScreen } from "./lazyPreload";
import { createElement, Suspense } from "react";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

describe("chunk load errors", () => {
  it.each([
    "Failed to fetch dynamically imported module: https://x/a.js",
    "error loading dynamically imported module",
    "Importing a module script failed.",
    "Unable to preload CSS for /assets/a.css",
  ])("recognises %s", (message) => {
    expect(isChunkLoadError(new TypeError(message))).toBe(true);
  });

  it("does not take an ordinary render error for a chunk error", () => {
    expect(
      isChunkLoadError(new Error("Cannot read properties of undefined")),
    ).toBe(false);
    expect(
      isChunkLoadError("Failed to fetch dynamically imported module"),
    ).toBe(false);
  });
});

describe("reload-once flag", () => {
  beforeEach(() => sessionStorage.clear());
  afterEach(() => sessionStorage.clear());

  it("reloads once on the first chunk error, then refuses a second reload", () => {
    const reload = vi.fn();

    const first = reloadOnceForChunkError(reload);
    const second = reloadOnceForChunkError(reload);

    expect(first).toBe(true);
    expect(sessionStorage.getItem("chunk-reload")).toBe("1");
    expect(second).toBe(false);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("is removed by clearChunkReloadFlag", () => {
    sessionStorage.setItem("chunk-reload", "1");
    clearChunkReloadFlag();
    expect(sessionStorage.getItem("chunk-reload")).toBeNull();
  });

  it("is cleared once a lazy screen chunk loads, so a later deploy can self-heal", async () => {
    sessionStorage.setItem("chunk-reload", "1");
    const Screen = lazyScreen(async () => ({
      default: () => createElement("p", null, "Chargé"),
    }));

    await render(
      createElement(Suspense, { fallback: null }, createElement(Screen)),
    );

    await expect.element(page.getByText("Chargé")).toBeVisible();
    expect(sessionStorage.getItem("chunk-reload")).toBeNull();
  });
});
