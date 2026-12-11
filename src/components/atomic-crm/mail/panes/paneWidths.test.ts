import {
  DEFAULT_WIDTHS,
  LIMITS,
  READER_MIN,
  clampWidths,
  readWidths,
  saveWidths,
  storageKey,
} from "./paneWidths";

describe("pane widths", () => {
  beforeEach(() => window.localStorage.clear());

  it("keeps each pane inside its limits", () => {
    expect(clampWidths({ folders: 10, list: 10 })).toEqual({
      folders: LIMITS.folders.min,
      list: LIMITS.list.min,
    });
    expect(clampWidths({ folders: 9000, list: 9000 })).toEqual({
      folders: LIMITS.folders.max,
      list: LIMITS.list.max,
    });
  });

  it("always leaves the reader its minimum width", () => {
    const total = 1100;
    const { folders, list } = clampWidths({ folders: 300, list: 640 }, total);

    expect(total - folders - list).toBeGreaterThanOrEqual(READER_MIN);
  });

  it("restores saved widths for the same user only", () => {
    saveWidths(storageKey("u1"), { folders: 260, list: 500 });

    expect(readWidths(storageKey("u1"))).toEqual({ folders: 260, list: 500 });
    expect(readWidths(storageKey("u2"))).toEqual(DEFAULT_WIDTHS);
  });

  it("falls back to the defaults on corrupt storage", () => {
    window.localStorage.setItem(storageKey("u1"), "{nope");

    expect(readWidths(storageKey("u1"))).toEqual(DEFAULT_WIDTHS);
  });

  it("clamps stored widths that fall outside the limits", () => {
    saveWidths(storageKey("u1"), { folders: 5000, list: 1 });

    expect(readWidths(storageKey("u1"))).toEqual({
      folders: LIMITS.folders.max,
      list: LIMITS.list.min,
    });
  });
});
