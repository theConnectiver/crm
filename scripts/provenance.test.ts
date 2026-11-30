import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");

const PINNED_COMMIT = "bfcb138bd549b03fa7c4a8c03c8212b6fd08b8bf";

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

describe("ADR files", () => {
  const adrs = [
    "ADR-002",
    "ADR-003",
    "ADR-004",
    "ADR-006",
    "ADR-010",
    "ADR-011",
    "ADR-012",
    "ADR-013",
    "ADR-014",
  ].map((id) => {
    const file = readdirSync("adr").find((name) => name.startsWith(id));
    return { id, file };
  });

  const REQUIRED_SECTIONS = [
    "## Context",
    "## Decision",
    "## Alternatives",
    "## Negative",
  ];

  it.each(adrs)("$id exists", ({ file }) => {
    expect(file).toBeDefined();
  });

  it.each(adrs)(
    "$id has context, decision, alternatives and negative sections",
    ({ file }) => {
      const text = read(join("adr", file!));
      for (const heading of REQUIRED_SECTIONS) {
        expect(text).toContain(heading);
      }
    },
  );

  it("every ADR file in adr/ has context, decision, alternatives and negative sections", () => {
    const files = readdirSync("adr").filter((name) =>
      /^ADR-\d+.*\.md$/.test(name),
    );
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const text = read(join("adr", file));
      for (const heading of REQUIRED_SECTIONS) {
        expect(text, `${file} misses ${heading}`).toContain(heading);
      }
    }
  });

  it("ADR-006 states that login depends on Stalwart availability", () => {
    const file = adrs.find((adr) => adr.id === "ADR-006")!.file!;
    expect(read(join("adr", file))).toMatch(
      /login depends on Stalwart availability/i,
    );
  });
});

describe("upstream provenance", () => {
  const upstream = read("UPSTREAM.md");

  it("UPSTREAM.md cites the pinned commit and the licence", () => {
    expect(upstream).toContain(PINNED_COMMIT);
    expect(upstream).toMatch(/\bMIT\b/);
  });

  it("LICENSE.md and NOTICE keep the upstream copyright", () => {
    const copyright =
      "Copyright (c) 2024-present, Francois Zaninotto, Marmelab";
    expect(read("LICENSE.md")).toContain("The MIT License (MIT)");
    expect(read("LICENSE.md")).toContain(copyright);
    expect(read("NOTICE")).toContain(copyright);
    expect(read("NOTICE")).toContain(PINNED_COMMIT);
  });

  it.each([
    [".claude/hooks", readdirSync(".claude/hooks")],
    [".husky", readdirSync(".husky")],
    ["scripts", readdirSync("scripts")],
  ])("every item of %s is listed as kept or removed", (dir, names) => {
    const files = names.filter((name) => statSync(join(dir, name)).isFile());
    const missing = files.filter(
      (name) => !upstream.includes(name) && !/\.test\./.test(name),
    );
    // Hook test files and lib/ are covered by a group line; hooks must be named.
    expect(missing).toEqual([]);
    expect(upstream).toMatch(/Removed/);
    expect(upstream).toMatch(/Kept/);
  });
});

describe("third-party calls", () => {
  it("src/ contains no telemetry, favicon.show or gravatar reference outside tests", () => {
    const sources = walk("src").filter(
      (path) => /\.(ts|tsx)$/.test(path) && !/\.test\.(ts|tsx)$/.test(path),
    );
    const pattern =
      /marmelab\.com\/[^\s"'`]*telemetry|-telemetry\.marmelab|favicon\.show|gravatar/i;
    const hits = sources.filter((path) => pattern.test(read(path)));
    expect(hits).toEqual([]);
  });
});

describe("Atomail provenance record", () => {
  const provenance = read("docs/provenance.md");

  it("names the pinned Atomail commit", () => {
    expect(provenance).toContain("daaffef12b44e051f9f586d469d08f7f6ebcc590");
  });

  it("states the licence status", () => {
    expect(provenance).toMatch(/licen[cs]e status/i);
  });

  it("states that nothing has been copied yet", () => {
    expect(provenance).toMatch(/nothing copied yet/i);
  });
});
