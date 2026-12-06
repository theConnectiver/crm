import { describe, expect, it } from "vitest";
import { hourAtOffset } from "./mailDrop";

describe("hour under the pointer", () => {
  it("is the hour of the slot the offset falls in", () => {
    expect(hourAtOffset(0, 48)).toBe(0);
    expect(hourAtOffset(5 * 48 + 10, 48)).toBe(5);
  });

  it("stays between 0 and 23", () => {
    expect(hourAtOffset(-30, 48)).toBe(0);
    expect(hourAtOffset(24 * 48 + 500, 48)).toBe(23);
  });
});
