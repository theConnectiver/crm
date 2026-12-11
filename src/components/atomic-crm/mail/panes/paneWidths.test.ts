import {
  DEFAULT_WIDTHS,
  LIMITS,
  READER_MIN,
  clampWidths,
  fitWidths,
  RAIL_WIDTH,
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

  it("fits the default widths in a 1004 px container with the reader intact", () => {
    const { folders, list } = fitWidths(DEFAULT_WIDTHS, 1004);

    expect(1004 - folders - list).toBeGreaterThanOrEqual(READER_MIN);
    expect({ folders, list }).toEqual(DEFAULT_WIDTHS);
  });

  it("shrinks widths saved on a wide screen when the container is narrow", () => {
    const saved = { folders: 360, list: 640 };

    const { folders, list } = fitWidths(saved, 1024);

    expect(1024 - folders - list).toBeGreaterThanOrEqual(READER_MIN);
    expect(fitWidths(saved, 2000)).toEqual(saved);
  });

  it("keeps the reader its minimum at every width while the window shrinks", () => {
    const saved = { folders: 300, list: 560 };

    for (let total = 2000; total >= 1004; total -= 37) {
      const { folders, list } = fitWidths(saved, total);
      expect(total - folders - list).toBeGreaterThanOrEqual(READER_MIN);
    }
  });

  it("lets the list use the room freed by a folded folder pane", () => {
    const { list } = fitWidths({ folders: 224, list: 640 }, 1100, true);

    expect(1100 - RAIL_WIDTH - list).toBeGreaterThanOrEqual(READER_MIN);
    expect(list).toBeGreaterThan(
      fitWidths({ folders: 224, list: 640 }, 1100).list,
    );
  });
});
