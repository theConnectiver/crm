import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, test } from "vitest";

// The entry chunk measured 2,631,019 bytes before the screens were split by
// route and 550,630 after. The limit sits ~10% above the measured value:
// raise it only on purpose, never to absorb a screen that should be lazy.
// Raised to 610,000 for the two dashboard action icons and the home texts,
// which live in the entry chunk (the dashboard itself stays lazy).
const MAIN_CHUNK_LIMIT_BYTES = 610_000;

describe("front bundle", () => {
  test("keeps the entry chunk under the limit and the screens in their own chunks", () => {
    // Arrange
    const outDir = mkdtempSync(path.join(tmpdir(), "bundle-"));
    try {
      // Act
      execFileSync(
        "npx",
        [
          "vite",
          "build",
          "--outDir",
          outDir,
          "--emptyOutDir",
          "--logLevel",
          "error",
        ],
        { stdio: "pipe", env: { ...process.env, NODE_ENV: "production" } },
      );
      const html = readFileSync(path.join(outDir, "index.html"), "utf8");
      const entry = html.match(/src="\.\/(assets\/[^"]+\.js)"/)?.[1];

      // Assert
      expect(entry, "index.html loads an entry script").toBeDefined();
      const size = statSync(path.join(outDir, entry as string)).size;
      expect(size).toBeLessThan(MAIN_CHUNK_LIMIT_BYTES);
      const swSource = readFileSync(path.join(outDir, "sw.js"), "utf8");
      expect(swSource).not.toMatch(/\.html?"/);
      expect(swSource).not.toMatch(/config\.js"/);
      expect(swSource).toContain("assets/");
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  }, 280_000);
});
