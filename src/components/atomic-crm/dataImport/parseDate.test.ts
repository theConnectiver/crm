import { ImportDateError, parseImportDate } from "./parseDate";

const NOW = new Date("2026-12-17T00:00:00Z");
const read = (text: string) => {
  const parsed = parseImportDate(text, NOW);
  return parsed.ok ? parsed.iso : parsed.code;
};

describe("parseImportDate", () => {
  it.each([
    ["2026-09-30", "2026-09-30T00:00:00.000Z"],
    ["2024-07-01T11:54:49.95+00:00", "2024-07-01T11:54:49.950Z"],
    ["30/09/2026", "2026-09-30T00:00:00.000Z"],
    ["30-09-2026", "2026-09-30T00:00:00.000Z"],
    ["30.09.2026", "2026-09-30T00:00:00.000Z"],
    ["3/4/2025", "2025-04-03T00:00:00.000Z"],
    ["30/09/26", "2026-09-30T00:00:00.000Z"],
    ["30/09/99", "1999-09-30T00:00:00.000Z"],
  ])("reads %s as %s", (text, expected) => {
    expect(read(text)).toBe(expected);
  });

  it("reads 09/10/2026 as 9 October, never 10 September", () => {
    expect(read("09/10/2026")).toBe("2026-10-09T00:00:00.000Z");
  });

  it.each([
    ["31/02/2026", "invalid_date"],
    ["2026-02-31", "invalid_date"],
    ["29/02/2025", "invalid_date"],
    ["13/13/2026", "invalid_date"],
    ["09/30/2026", "invalid_date"],
    ["next quarter", "invalid_format"],
    ["30/09", "invalid_format"],
    ["30/09/2026 extra", "invalid_format"],
  ])("rejects %s with %s instead of guessing a date", (text, code) => {
    expect(read(text)).toBe(code);
  });

  it("accepts 29 February of a leap year", () => {
    expect(read("29/02/2028")).toBe("2028-02-29T00:00:00.000Z");
  });

  it("carries the row, column, value and code of a refused date", () => {
    const error = new ImportDateError(
      3,
      "first_seen",
      "31/02/2026",
      "invalid_date",
    );
    expect(error).toMatchObject({
      row: 3,
      column: "first_seen",
      value: "31/02/2026",
      code: "invalid_date",
    });
  });
});
