import { transformFilter } from "./transformFilter";
import { transformIlikeFilter } from "./transformIlikeFilter";

const matches = (pattern: string, text: string) =>
  new RegExp(transformIlikeFilter(pattern), "i").test(text);

it("matches text containing the pattern when it has a wildcard on both sides", () => {
  expect(matches("*acme*", "https://www.acme.test/about")).toBe(true);
});

it("does not match text without the pattern", () => {
  expect(matches("*acme*", "https://other.test")).toBe(false);
});

it("ignores case", () => {
  expect(matches("*ACME*", "https://www.Acme.test")).toBe(true);
});

it("anchors the start when only the end has a wildcard", () => {
  expect(matches("https*", "https://acme.test")).toBe(true);
  expect(matches("https*", "see https://acme.test")).toBe(false);
});

it("anchors the end when only the start has a wildcard", () => {
  expect(matches("*.test", "https://acme.test")).toBe(true);
  expect(matches("*.test", "https://acme.test/about")).toBe(false);
});

it("treats regular expression characters literally", () => {
  expect(matches("*a.me*", "https://acme.test")).toBe(false);
  expect(matches("*a.me*", "a.me")).toBe(true);
});

it("throws when the value is not a string", () => {
  expect(() => transformIlikeFilter(1)).toThrow(
    "Invalid '@ilike' filter value, expected a string, got: 1",
  );
});

it("maps an ilike filter to the FakeRest text search key", () => {
  expect(transformFilter({ "website@ilike": "*acme*" })).toEqual({
    website_q: "^.*acme.*$",
  });
});
