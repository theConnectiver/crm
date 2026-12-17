import { describe, expect, it } from "vitest";
import { findBudgetBreaches, formatMeasures } from "./perfBudget";

describe("findBudgetBreaches", () => {
  it("equal to budget is not a breach", () => {
    // Arrange
    const measures = { lcpMs: 2500, inpMs: 200 };

    // Act
    const breaches = findBudgetBreaches(measures);

    // Assert
    expect(breaches).toEqual([]);
  });

  it("over budget reports its metric", () => {
    // Arrange
    const measures = { lcpMs: 2501, inpMs: 200 };

    // Act
    const breaches = findBudgetBreaches(measures);

    // Assert
    expect(breaches).toEqual([
      { metric: "LCP", measured: 2501, budget: 2500 },
    ]);
  });

  it("both over gives two breaches", () => {
    // Arrange
    const measures = { lcpMs: 2600, inpMs: 250 };

    // Act
    const breaches = findBudgetBreaches(measures);

    // Assert
    expect(breaches).toEqual([
      { metric: "LCP", measured: 2600, budget: 2500 },
      { metric: "INP", measured: 250, budget: 200 },
    ]);
  });
});

describe("formatMeasures", () => {
  it("formatted output names the failing metric and its budget", () => {
    // Arrange
    const measures = { lcpMs: 2500, inpMs: 201 };

    // Act
    const formatted = formatMeasures(measures);

    // Assert
    expect(formatted).toBe(
      "LCP: 2500 ms (budget 2500 ms)\nINP: 201 ms (budget 200 ms)",
    );
    expect(formatted).toContain("INP");
    expect(formatted).toContain("budget 200 ms");
  });
});
