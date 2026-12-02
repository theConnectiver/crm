import { describe, expect, it } from "vitest";
import { zoneChoices, zoneLabel } from "./zoneChoices";

describe("time zone choices", () => {
  it("offers fewer than 60 zones, each by its IANA name", () => {
    const choices = zoneChoices("Europe/Paris", "fr");

    expect(choices.length).toBeGreaterThan(20);
    expect(choices.length).toBeLessThan(60);
    expect(choices.map((c) => c.value)).toEqual(
      expect.arrayContaining(["UTC", "Europe/Paris", "Asia/Tokyo"]),
    );
  });

  it("labels each zone with its place and its offset, short enough for a phone", () => {
    expect(zoneLabel("Europe/Paris", "fr")).toMatch(/^Paris \(UTC\+[12]\)$/);
    expect(zoneLabel("America/New_York", "fr")).toMatch(
      /^New York \(UTC[-\u2212][45]\)$/,
    );
    expect(zoneLabel("Asia/Kolkata", "fr")).toBe("Kolkata (UTC+5:30)");
    expect(zoneLabel("UTC", "fr")).toBe("UTC");
    const labels = zoneChoices("Europe/Paris", "fr").map((c) => c.label);
    expect(labels.every((label) => label.length <= 32)).toBe(true);
    expect(
      labels.some((label) =>
        /Central European|Standard Time|heure/.test(label),
      ),
    ).toBe(false);
  });

  it("adds the zone in use when it is not in the short list", () => {
    const choices = zoneChoices("Pacific/Fiji", "fr");

    expect(choices.map((c) => c.value)).toContain("Pacific/Fiji");
    expect(choices.length).toBeLessThan(60);
  });

  it("ignores a zone the browser does not know", () => {
    expect(zoneChoices("Nowhere/Land", "fr").map((c) => c.value)).not.toContain(
      "Nowhere/Land",
    );
  });

  it("names the places in French when the language is French", () => {
    expect(zoneLabel("Europe/London", "fr")).toMatch(/^Londres \(UTC/);
    expect(zoneLabel("Africa/Cairo", "fr")).toMatch(/^Le Caire \(UTC/);
    expect(zoneLabel("Asia/Dubai", "fr")).toMatch(/^Dubaï \(UTC/);
    expect(zoneLabel("Europe/London", "en")).toMatch(/^London \(UTC/);
  });
});
