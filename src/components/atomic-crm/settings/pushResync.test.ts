import { afterEach, describe, expect, it, vi } from "vitest";
import { rememberEndpoint } from "./pushResync";

afterEach(() => vi.restoreAllMocks());

describe("rememberEndpoint", () => {
  it("warns with context and does not throw when storage is blocked", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    expect(() => rememberEndpoint("https://push.example/1")).not.toThrow();

    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("push resync"),
      expect.any(Error),
    );
  });
});
