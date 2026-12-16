import { lazyScreen } from "./lazyPreload";
import { createElement, Suspense } from "react";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import * as guard from "./chunkReload";
import { isChunkLoadError } from "./chunkReload";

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

describe("automatic chunk reload guard", () => {
  beforeEach(() => {
    sessionStorage.clear();
    guard.resetReloadGuardForTests();
  });
  afterEach(() => sessionStorage.clear());

  const clockAt = (ms: number) => () => ms;

  it("reloads on the first chunk error and stores the time of that reload", () => {
    const reload = vi.fn();

    const reloaded = guard.reloadOnceForChunkError(reload, clockAt(1_000));

    expect(reloaded).toBe(true);
    expect(reload).toHaveBeenCalledOnce();
    expect(sessionStorage.getItem("chunk-reload")).toBe("1000");
  });

  it("refuses a second reload 2 s later even when a lazy chunk loaded in between", async () => {
    const reload = vi.fn();
    guard.reloadOnceForChunkError(reload, clockAt(1_000));
    const Screen = lazyScreen(async () => ({
      default: () => createElement("p", null, "Chargé"),
    }));
    await render(
      createElement(Suspense, { fallback: null }, createElement(Screen)),
    );
    await expect.element(page.getByText("Chargé")).toBeVisible();

    const reloaded = guard.reloadOnceForChunkError(reload, clockAt(3_000));

    expect(reloaded).toBe(false);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("refuses a second reload 2 s later even when the flag was removed by hand", () => {
    const reload = vi.fn();
    guard.reloadOnceForChunkError(reload, clockAt(1_000));
    sessionStorage.removeItem("chunk-reload");

    const reloaded = guard.reloadOnceForChunkError(reload, clockAt(3_000));

    expect(reloaded).toBe(false);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("allows a second reload once 11 s have passed", () => {
    const reload = vi.fn();
    guard.reloadOnceForChunkError(reload, clockAt(1_000));

    const reloaded = guard.reloadOnceForChunkError(reload, clockAt(12_000));

    expect(reloaded).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it("uses the 10 s guard window as the threshold", () => {
    const reload = vi.fn();
    guard.reloadOnceForChunkError(reload, clockAt(0));

    expect(
      guard.reloadOnceForChunkError(
        reload,
        clockAt(guard.CHUNK_RELOAD_GUARD_MS - 1),
      ),
    ).toBe(false);
    expect(
      guard.reloadOnceForChunkError(
        reload,
        clockAt(guard.CHUNK_RELOAD_GUARD_MS),
      ),
    ).toBe(true);
  });

  it("does not reload when sessionStorage is unavailable", () => {
    const reload = vi.fn();
    const setItem = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new Error("quota");
      });

    const reloaded = guard.reloadOnceForChunkError(reload, clockAt(1_000));
    setItem.mockRestore();

    expect(reloaded).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});
