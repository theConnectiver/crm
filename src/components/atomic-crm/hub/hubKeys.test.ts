import { hubBackTarget, hubTimelineKey, parseHubTab } from "./hubKeys";

describe("hubBackTarget", () => {
  it("returns the page the user came from when it is an address inside the app", () => {
    expect(hubBackTarget("/companies/3/show")).toBe("/companies/3/show");
  });

  it.each([
    null,
    "",
    "https://evil.test",
    "//evil.test",
    "javascript:alert(1)",
  ])("falls back to the contact list for %s", (from) => {
    expect(hubBackTarget(from)).toBe("/contacts");
  });
});

describe("parseHubTab", () => {
  it("maps the addresses written before the hub to the new tabs", () => {
    expect(parseHubTab("notes")).toBe("thread");
    expect(parseHubTab("tasks")).toBe("tasks");
    expect(parseHubTab("details")).toBe("infos");
  });

  it("falls back to the thread for an unknown tab", () => {
    expect(parseHubTab("nope")).toBe("thread");
    expect(parseHubTab(null)).toBe("thread");
  });
});

describe("hubTimelineKey", () => {
  it("is the same prefix for a numeric and a string contact id", () => {
    expect(hubTimelineKey(7)).toEqual(["hub", "timeline", "7"]);
    expect(hubTimelineKey("7")).toEqual(hubTimelineKey(7));
  });
});
