import { describe, expect, it } from "vitest";
import { estimateMean, pairedTTest } from "../../src/experiments/statistics.js";

describe("experiment statistics", () => {
  it("computes a mean and 95 percent confidence interval", () => {
    expect(estimateMean([1, 2, 3])).toEqual({
      mean: 2,
      lower95: 2 - 4.303 * Math.sqrt(1 / 3),
      upper95: 2 + 4.303 * Math.sqrt(1 / 3),
    });
  });

  it("computes paired differences and standardized effect size", () => {
    const result = pairedTTest([10, 20, 30, 40], [8, 17, 26, 35]);
    expect(result.mean).toBe(-3.5);
    expect(result.samples).toBe(4);
    expect(result.effectSizeCohensDz).toBeCloseTo(-3.5 / Math.sqrt(5 / 3));
    expect(result.lower95).toBeLessThan(result.mean);
    expect(result.upper95).toBeGreaterThan(result.mean);
    expect(result.pValueApprox).toBeGreaterThan(0);
  });
});
