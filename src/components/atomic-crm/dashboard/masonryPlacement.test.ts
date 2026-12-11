import { describe, expect, it } from "vitest";

import { placeMasonry } from "./masonryPlacement";

const GAP = 10;
const bottomOf = (
  placements: ReturnType<typeof placeMasonry>["placements"],
  id: string,
) => {
  const p = placements.get(id)!;
  return p.top + p.height;
};

describe("placeMasonry", () => {
  it("ends every column at the same line", () => {
    const { placements, height } = placeMasonry(
      [
        { id: "a", span: 2, height: 300 },
        { id: "b", span: 1, height: 120 },
        { id: "c", span: 1, height: 200 },
        { id: "d", span: 2, height: 100 },
        { id: "e", span: 1, height: 400 },
      ],
      3,
      GAP,
    );
    for (const id of ["a", "b", "c", "d", "e"]) {
      const p = placements.get(id)!;
      expect(p.height).toBeGreaterThanOrEqual(
        { a: 300, b: 120, c: 200, d: 100, e: 400 }[id]!,
      );
    }
    const bottoms = [0, 1, 2].map((column) =>
      Math.max(
        ...[...placements.values()]
          .filter((p) => p.column <= column && column < p.column + p.span)
          .map((p) => p.top + p.height),
      ),
    );
    expect(new Set(bottoms).size).toBe(1);
    expect(bottoms[0]).toBe(height);
  });

  it("stretches the card above a wide card instead of leaving a hole", () => {
    const { placements } = placeMasonry(
      [
        { id: "tall", span: 1, height: 300 },
        { id: "short", span: 1, height: 100 },
        { id: "wide", span: 2, height: 100 },
      ],
      2,
      GAP,
    );
    expect(placements.get("wide")!.top).toBe(310);
    expect(bottomOf(placements, "short") + GAP).toBe(310);
  });

  it("puts everything in one column when there is only one", () => {
    const { placements, height } = placeMasonry(
      [
        { id: "a", span: 3, height: 50 },
        { id: "b", span: 1, height: 70 },
      ],
      1,
      GAP,
    );
    expect(placements.get("b")!.top).toBe(60);
    expect(height).toBe(130);
  });
});
