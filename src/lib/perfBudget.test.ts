import { describe, expect, it } from "vitest";
import {
  findBudgetBreaches,
  formatBreaches,
  formatMeasures,
} from "./perfBudget";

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

describe("findBudgetBreaches when measures are missing", () => {
  it("returns LCP and INP missing breaches and never treats missing measures as zero", () => {
    // Arrange
    const measures = {};

    // Act
    const breaches = findBudgetBreaches(measures);

    // Assert
    expect(breaches).toEqual([
      { metric: "LCP", measured: null, budget: 2500 },
      { metric: "INP", measured: null, budget: 200 },
    ]);
  });

  it("returns only the INP missing breach when LCP is measured", () => {
    // Arrange
    const measures = { lcpMs: 1000 };

    // Act
    const breaches = findBudgetBreaches(measures);

    // Assert
    expect(breaches).toEqual([{ metric: "INP", measured: null, budget: 200 }]);
  });

  it("returns only the LCP missing breach when INP is measured", () => {
    // Arrange
    const measures = { inpMs: 100 };

    // Act
    const breaches = findBudgetBreaches(measures);

    // Assert
    expect(breaches).toEqual([{ metric: "LCP", measured: null, budget: 2500 }]);
  });
});

describe("formatMeasures when measures are missing", () => {
  it("reports LCP and INP as not measured with their budgets", () => {
    // Arrange
    const measures = {};

    // Act
    const formatted = formatMeasures(measures);

    // Assert
    expect(formatted).toBe(
      "LCP: not measured (budget 2500 ms)\nINP: not measured (budget 200 ms)",
    );
  });
});

describe("formatBreaches", () => {
  it("formats the two missing breaches as not measured", () => {
    // Arrange
    const breaches = [
      { metric: "LCP" as const, measured: null, budget: 2500 },
      { metric: "INP" as const, measured: null, budget: 200 },
    ];

    // Act
    const formatted = formatBreaches(breaches);

    // Assert
    expect(formatted).toBe("LCP not measured\nINP not measured");
  });

  it("formats an over-budget breach with measured and budget milliseconds", () => {
    // Arrange
    const breaches = [{ metric: "LCP" as const, measured: 2600, budget: 2500 }];

    // Act
    const formatted = formatBreaches(breaches);

    // Assert
    expect(formatted).toBe("LCP 2600 ms over budget 2500 ms");
  });
});
