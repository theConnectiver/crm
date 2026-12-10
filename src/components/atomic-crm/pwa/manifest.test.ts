import { describe, expect, it } from "vitest";

// Lazy glob: gives the file list without fetching any of them.
const publicFiles = Object.keys(
  import.meta.glob("/public/**/*", { query: "?url" }),
);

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

  it("lists a 192 and a 512 icon plus a maskable one, all present in public/", async () => {
    const { icons } = await loadManifest();
    const has = (sizes: string, purpose: string) =>
      icons.some(
        (icon) => icon.sizes === sizes && (icon.purpose ?? "any") === purpose,
      );
    expect(has("192x192", "any")).toBe(true);
    expect(has("512x512", "any")).toBe(true);
    expect(icons.some((icon) => icon.purpose === "maskable")).toBe(true);
    const missing = icons
      .map((icon) => icon.src)
      .filter((src) => !publicFiles.includes(`/public/${src}`));
    expect(missing).toEqual([]);
  });
});
