import { describe, expect, it } from "vitest";
import { readableNames } from "./calendarNames";

describe("readable calendar names", () => {
  it("keeps an ordinary name as it is", () => {
    expect(
      readableNames([{ id: "w", name: "  Work " }], "Agenda personnel"),
    ).toEqual({
      w: "Work",
    });
  });

  it("replaces an address or a server label, numbering the following ones", () => {
    const names = readableNames(
      [
        { id: "a", name: "Stalwart Calendar (admin@mail.example.test)" },
        { id: "b", name: "admin@mail.example.test" },
        { id: "c" },
        { id: "d", name: "CONNECTIVE" },
      ],
      "Agenda personnel",
    );

    expect(names).toEqual({
      a: "Agenda personnel",
      b: "Agenda personnel (2)",
      c: "Agenda personnel (3)",
      d: "CONNECTIVE",
    });
    expect(Object.values(names).join(" ")).not.toContain("@");
  });

  it("shows a known name in the translation given, whatever its case", () => {
    const names = readableNames(
      [
        { id: "a", name: "Work" },
        { id: "b", name: " personal " },
        { id: "c", name: "CONNECTIVE" },
      ],
      "Personnel",
      new Map([
        ["personal", "Personnel"],
        ["work", "Travail"],
      ]),
    );

    expect(names).toEqual({ a: "Travail", b: "Personnel", c: "CONNECTIVE" });
  });
});
