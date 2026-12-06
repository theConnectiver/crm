import { describe, expect, it } from "vitest";
import {
  clockText,
  createRange,
  durationText,
  isoOf,
  minutesFromPixels,
  moveRange,
  movedBeyond,
  resizeRange,
  snapMinutes,
  timesOf,
  toInstant,
} from "./dragMath";

describe("snapMinutes", () => {
  it("rounds to the nearest quarter hour", () => {
    expect(snapMinutes(7)).toBe(0);
    expect(snapMinutes(8)).toBe(15);
    expect(snapMinutes(22)).toBe(15);
    expect(snapMinutes(23)).toBe(30);
    expect(snapMinutes(-40)).toBe(-45);
  });

  it("never returns negative zero", () => {
    expect(Object.is(snapMinutes(-3), 0)).toBe(true);
  });
});

describe("minutesFromPixels", () => {
  it("reads 24 px of a 48 px hour as 30 minutes", () => {
    expect(minutesFromPixels(24, 48)).toBe(30);
    expect(minutesFromPixels(-48, 48)).toBe(-60);
  });
});

describe("movedBeyond", () => {
  it("is true only past the distance", () => {
    expect(movedBeyond({ x: 0, y: 0 }, { x: 3, y: 3 }, 4)).toBe(true);
    expect(movedBeyond({ x: 0, y: 0 }, { x: 2, y: 2 }, 4)).toBe(false);
  });
});

describe("moveRange", () => {
  it("moves a range and keeps its length", () => {
    expect(moveRange({ startMin: 600, durationMin: 60 }, 120)).toEqual({
      startMin: 720,
      endMin: 780,
    });
  });

  it("stops at the start of the day", () => {
    expect(moveRange({ startMin: 60, durationMin: 60 }, -300)).toEqual({
      startMin: 0,
      endMin: 60,
    });
  });

  it("stops so that the end is at most midnight", () => {
    expect(moveRange({ startMin: 1320, durationMin: 60 }, 300)).toEqual({
      startMin: 1380,
      endMin: 1440,
    });
  });
});

describe("resizeRange", () => {
  it("moves the end and keeps the start", () => {
    expect(resizeRange({ startMin: 600, endMin: 660 }, 30)).toEqual({
      startMin: 600,
      endMin: 690,
    });
  });

  it("keeps at least 15 minutes", () => {
    expect(resizeRange({ startMin: 600, endMin: 660 }, -300)).toEqual({
      startMin: 600,
      endMin: 615,
    });
  });

  it("stops at midnight", () => {
    expect(resizeRange({ startMin: 1300, endMin: 1400 }, 300)).toEqual({
      startMin: 1300,
      endMin: 1440,
    });
  });
});

describe("toInstant", () => {
  it("reads a minute of the day on the clock of the zone", () => {
    expect(toInstant("2026-12-07", 9 * 60 + 15, "Europe/Paris")).toBe(
      Date.UTC(2026, 11, 7, 8, 15),
    );
  });

  it("follows the daylight-saving change of the day", () => {
    expect(toInstant("2026-03-29", 3 * 60, "Europe/Paris")).toBe(
      Date.UTC(2026, 2, 29, 1, 0),
    );
  });

  it("reads minute 1440 as the next midnight", () => {
    expect(toInstant("2026-12-07", 1440, "UTC")).toBe(Date.UTC(2026, 11, 8));
  });
});

describe("isoOf and clockText", () => {
  it("writes the UTC form the appointments API takes", () => {
    expect(isoOf(Date.UTC(2026, 11, 7, 9, 0))).toBe("2026-12-07T09:00:00Z");
  });

  it("writes a minute of the day as a 24-hour clock", () => {
    expect(clockText(0)).toBe("00:00");
    expect(clockText(9 * 60 + 15)).toBe("09:15");
    expect(clockText(1440)).toBe("00:00");
  });
});

describe("durationText", () => {
  it("writes an ISO 8601 duration", () => {
    expect(durationText(45 * 60_000)).toBe("PT45M");
    expect(durationText(2 * 3_600_000)).toBe("PT2H");
    expect(durationText(90 * 60_000)).toBe("PT1H30M");
  });
});

describe("timesOf", () => {
  it("writes the start on the clock of the event's own zone", () => {
    expect(
      timesOf(
        { timeZone: "America/New_York" },
        Date.UTC(2026, 11, 7, 15, 0),
        Date.UTC(2026, 11, 7, 16, 30),
        "Europe/Paris",
      ),
    ).toEqual({ start: "2026-12-07T10:00:00", duration: "PT1H30M" });
  });

  it("uses the viewer's zone when the event has none", () => {
    expect(
      timesOf(
        { timeZone: null },
        Date.UTC(2026, 11, 7, 15, 0),
        Date.UTC(2026, 11, 7, 16, 0),
        "Europe/Paris",
      ),
    ).toEqual({ start: "2026-12-07T16:00:00", duration: "PT1H" });
  });
});

describe("createRange", () => {
  it("orders the two ends and snaps them to quarter hours", () => {
    expect(createRange(13 * 60, 14 * 60 + 30)).toEqual({
      startMin: 780,
      endMin: 870,
    });
    // Dragged upwards: 14:20 snaps to 14:15.
    expect(createRange(15 * 60, 14 * 60 + 20)).toEqual({
      startMin: 855,
      endMin: 900,
    });
  });

  it("gives a range with no length one hour from where it was pressed", () => {
    expect(createRange(600, 603)).toEqual({ startMin: 600, endMin: 660 });
  });

  it("keeps the range inside the day", () => {
    expect(createRange(1430, 1430)).toEqual({ startMin: 1380, endMin: 1440 });
    expect(createRange(-50, 30)).toEqual({ startMin: 0, endMin: 30 });
    expect(createRange(1400, 1600)).toEqual({ startMin: 1395, endMin: 1440 });
  });
});
