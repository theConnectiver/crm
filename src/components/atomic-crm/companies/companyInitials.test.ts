import { describe, expect, it } from "vitest";
import { getCompanyInitials } from "./companyInitials";

describe("getCompanyInitials", () => {
  it("keeps the first letter of the first two words", () => {
    expect(getCompanyInitials("acme industries group")).toBe("AI");
  });
  it("returns one letter for a one-word name", () => {
    expect(getCompanyInitials("Globex")).toBe("G");
  });
  it("returns an empty string when the name is missing or blank", () => {
    expect(getCompanyInitials("  ")).toBe("");
    expect(getCompanyInitials()).toBe("");
  });
});
