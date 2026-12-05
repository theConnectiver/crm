import { ownerDisplayName } from "./ownerDisplayName";

describe("ownerDisplayName", () => {
  it("capitalises each word of a dotted local part", () => {
    expect(ownerDisplayName({ email: "marie.dupont@example.test" })).toBe(
      "Marie Dupont",
    );
  });

  it("splits on underscores and dashes too", () => {
    expect(ownerDisplayName({ email: "jean-luc_picard@example.test" })).toBe(
      "Jean Luc Picard",
    );
  });

  it("capitalises a single-word local part", () => {
    expect(ownerDisplayName({ email: "root@example.test" })).toBe("Root");
  });

  it("falls back to the address when there is no usable local part", () => {
    expect(ownerDisplayName({ email: "@example.test" })).toBe("@example.test");
  });
});
