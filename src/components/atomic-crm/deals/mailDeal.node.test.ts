import { describe, expect, it } from "vitest";
import {
  dealNameFromSubject,
  senderHost,
  websiteMatchesHost,
} from "./mailDeal";

describe("dealNameFromSubject", () => {
  it("drops the reply and forward prefixes", () => {
    expect(dealNameFromSubject("Re: Quote for Friday", "New deal")).toBe(
      "Quote for Friday",
    );
    expect(dealNameFromSubject("Fwd: Re: Quote for Friday", "New deal")).toBe(
      "Quote for Friday",
    );
  });

  it("falls back when the subject has no title left", () => {
    expect(dealNameFromSubject("Re:", "New deal")).toBe("New deal");
    expect(dealNameFromSubject("   ", "New deal")).toBe("New deal");
  });
});

describe("senderHost", () => {
  it("returns the lower-cased domain of a company address", () => {
    expect(senderHost("Zoe@Acme.Test")).toBe("acme.test");
  });

  it("returns null for a free mail host", () => {
    expect(senderHost("zoe@gmail.com")).toBeNull();
  });

  it("returns null for an address without a usable domain", () => {
    expect(senderHost("zoe")).toBeNull();
    expect(senderHost("zoe@localhost")).toBeNull();
    expect(senderHost("zoe@a_b%.test")).toBeNull();
  });
});

describe("websiteMatchesHost", () => {
  it("matches a web site with or without scheme and www", () => {
    expect(websiteMatchesHost("https://www.acme.test/about", "acme.test")).toBe(
      true,
    );
    expect(websiteMatchesHost("acme.test", "acme.test")).toBe(true);
  });

  it("does not match another domain that merely contains the host", () => {
    expect(websiteMatchesHost("https://notacme.test", "acme.test")).toBe(false);
    expect(
      websiteMatchesHost("https://acme.test.evil.example", "acme.test"),
    ).toBe(false);
  });

  it("does not match an empty web site", () => {
    expect(websiteMatchesHost(null, "acme.test")).toBe(false);
    expect(websiteMatchesHost("", "acme.test")).toBe(false);
  });
});
