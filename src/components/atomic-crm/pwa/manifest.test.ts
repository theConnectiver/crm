import { describe, expect, it } from "vitest";

type Icon = { src: string; sizes: string; purpose?: string };
type Manifest = Record<string, unknown> & { icons: Icon[] };

const loadManifest = async (): Promise<Manifest> =>
  (await fetch("/manifest.json")).json();

describe("the web manifest", () => {
  it("carries the fields Chrome and Edge need to offer the install", async () => {
    const manifest = await loadManifest();
    expect(manifest).toMatchObject({
      name: "COSMO CRM",
      short_name: "COSMO CRM",
      id: "./",
      start_url: ".",
      scope: "./",
      display: "standalone",
    });
    expect(manifest.theme_color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(manifest.background_color).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it("lists a 192 and a 512 icon plus a maskable one, all served", async () => {
    const { icons } = await loadManifest();
    const has = (sizes: string, purpose: string) =>
      icons.some(
        (icon) => icon.sizes === sizes && (icon.purpose ?? "any") === purpose,
      );
    expect(has("192x192", "any")).toBe(true);
    expect(has("512x512", "any")).toBe(true);
    expect(icons.some((icon) => icon.purpose === "maskable")).toBe(true);
    const statuses = await Promise.all(
      icons.map(async (icon) => [icon.src, (await fetch(`/${icon.src}`)).ok]),
    );
    expect(statuses.filter(([, ok]) => !ok)).toEqual([]);
  });
});
