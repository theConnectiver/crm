import { clamp, readStoredSize, storedFlag } from "./splitStorage";

describe("persisted pane sizes", () => {
  beforeEach(() => window.localStorage.clear());

  it("returns the stored size when it is inside the bounds", () => {
    window.localStorage.setItem("k", "480");
    expect(readStoredSize("k", 300, 900, 520)).toBe(480);
  });

  it.each(["abc", "", "NaN", "Infinity", "100", "5000", "{}"])(
    "falls back to the default for the corrupt value %j",
    (raw) => {
      window.localStorage.setItem("k", raw);
      expect(readStoredSize("k", 300, 900, 520)).toBe(520);
    },
  );

  it("falls back to the default when nothing is stored", () => {
    expect(readStoredSize("missing", 300, 900, 520)).toBe(520);
  });

  it("clamps into the bounds", () => {
    expect(clamp(10, 300, 900)).toBe(300);
    expect(clamp(5000, 300, 900)).toBe(900);
  });

  it("reads a flag only from 0 or 1", () => {
    window.localStorage.setItem("f", "1");
    expect(storedFlag("f", false)).toBe(true);
    window.localStorage.setItem("f", "yes");
    expect(storedFlag("f", false)).toBe(false);
  });
});
