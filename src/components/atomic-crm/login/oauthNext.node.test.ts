import { describe, expect, it } from "vitest";
import { oauthNextPath } from "./oauthNext";

describe("oauthNextPath", () => {
  it("accepts the consent page of this server", () => {
    const next = "/oauth/consent?client_id=abc&state=x%20y";
    expect(oauthNextPath(`?next=${encodeURIComponent(next)}`)).toBe(next);
  });

  it("refuses anything that could leave this site or reach another page", () => {
    for (const next of [
      "https://evil.example/oauth/consent?x=1",
      "//evil.example/oauth/consent?x=1",
      "/oauth/consent?x=1\\evil",
      "/api/contacts",
      "/oauth/authorize?x=1",
    ]) {
      expect(
        oauthNextPath(`?next=${encodeURIComponent(next)}`),
        next,
      ).toBeNull();
    }
    expect(oauthNextPath("")).toBeNull();
  });
});
