export interface Estimate {
  mean: number;
  lower95: number;
  upper95: number;
}

export interface PairedTest extends Estimate {
  effectSizeCohensDz: number;
  tStatistic: number;
  pValueApprox: number;
  samples: number;
}

function criticalT95(degreesOfFreedom: number): number {
  const table: Record<number, number> = {
    1: 12.706,
    2: 4.303,
    3: 3.182,
    4: 2.776,
    5: 2.571,
    6: 2.447,
    7: 2.365,
    8: 2.306,
    9: 2.262,
    10: 2.228,
    11: 2.201,
    12: 2.179,
    13: 2.16,
    14: 2.145,
    15: 2.131,
    16: 2.12,
    17: 2.11,
    18: 2.101,
    19: 2.093,
    20: 2.086,
    21: 2.08,
    22: 2.074,
    23: 2.069,
    24: 2.064,
    25: 2.06,
    26: 2.056,
    27: 2.052,
    28: 2.048,
    29: 2.045,
  };
  return table[degreesOfFreedom] ?? 1.96;
}

function normalCdf(value: number): number {
  const absolute = Math.abs(value) / Math.sqrt(2);
  const t = 1 / (1 + 0.3275911 * absolute);
  const erf =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-absolute * absolute);
  return 0.5 * (1 + Math.sign(value) * erf);
}

export function estimateMean(values: readonly number[]): Estimate {
  if (values.length === 0) return { mean: 0, lower95: 0, upper95: 0 };
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  if (values.length === 1) return { mean, lower95: mean, upper95: mean };
  const variance =
    values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1);
  const halfWidth = criticalT95(values.length - 1) * Math.sqrt(variance / values.length);
  return { mean, lower95: mean - halfWidth, upper95: mean + halfWidth };
}

export function pairedTTest(baseline: readonly number[], treatment: readonly number[]): PairedTest {
  if (baseline.length !== treatment.length || baseline.length === 0) {
    throw new RangeError("paired samples must be non-empty and have equal length");
  }
  const differences = treatment.map((value, index) => value - (baseline[index] ?? 0));
  const estimate = estimateMean(differences);
  if (differences.length < 2) {
    return {
      ...estimate,
      effectSizeCohensDz: 0,
      tStatistic: 0,
      pValueApprox: 1,
      samples: differences.length,
    };
  }
  const variance =
    differences.reduce((sum, value) => sum + (value - estimate.mean) ** 2, 0) /
    (differences.length - 1);
  const standardDeviation = Math.sqrt(variance);
  const standardError = standardDeviation / Math.sqrt(differences.length);
  const tStatistic = standardError === 0 ? 0 : estimate.mean / standardError;
  const pValueApprox = Math.max(1e-16, Math.min(1, 2 * (1 - normalCdf(Math.abs(tStatistic)))));
  return {
    ...estimate,
    effectSizeCohensDz: standardDeviation === 0 ? 0 : estimate.mean / standardDeviation,
    tStatistic,
    pValueApprox,
    samples: differences.length,
  };
}
