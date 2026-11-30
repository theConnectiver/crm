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

  it("names the zones in French", () => {
    expect(zoneLabel("Europe/Paris", "fr")).toMatch(
      /^Paris · heure .*Europe centrale/,
    );
    expect(zoneLabel("America/New_York", "fr")).toMatch(/^New York · heure/);
    expect(zoneLabel("UTC", "fr")).toMatch(/universel/i);
    const labels = zoneChoices("Europe/Paris", "fr").map((c) => c.label);
    expect(
      labels.some((label) => /Central European|Standard Time/.test(label)),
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
});
