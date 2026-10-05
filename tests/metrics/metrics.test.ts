import { describe, expect, it } from "vitest";
import { calculateMetrics, nearestRankPercentile } from "../../src/metrics/index.js";
import type { SimulationResult } from "../../src/core/types.js";

const result: SimulationResult = {
  completedTasks: [
    {
      taskId: "a",
      vmId: "vm-a",
      arrivalTimeMs: 0,
      deadlineMs: 8,
      priority: "high",
      startedAtMs: 2,
      completedAtMs: 10,
      attributedCostUsd: 0.01,
      cpuCores: 1,
      memoryMiB: 100,
      vmCpuCapacityCores: 2,
      vmMemoryCapacityMiB: 200,
      placementFragmentation: 0.2,
    },
    {
      taskId: "b",
      vmId: "vm-a",
      arrivalTimeMs: 10,
      deadlineMs: 20,
      priority: "low",
      startedAtMs: 10,
      completedAtMs: 20,
      attributedCostUsd: 0.02,
      cpuCores: 2,
      memoryMiB: 200,
      vmCpuCapacityCores: 2,
      vmMemoryCapacityMiB: 200,
      placementFragmentation: 0.4,
    },
    {
      taskId: "c",
      vmId: "vm-b",
      arrivalTimeMs: 20,
      deadlineMs: 30,
      priority: "normal",
      startedAtMs: 25,
      completedAtMs: 35,
      attributedCostUsd: 0.03,
      cpuCores: 1,
      memoryMiB: 50,
      vmCpuCapacityCores: 1,
      vmMemoryCapacityMiB: 100,
      placementFragmentation: 0.6,
    },
  ],
  unschedulableTaskIds: [],
  eventsProcessed: 0,
  eventTrace: [],
  finishedAtMs: 40,
  vmUsage: [
    {
      vmId: "vm-a",
      cpuCapacityCores: 2,
      memoryCapacityMiB: 200,
      provisionedMs: 40,
      provisionedCostUsd: 0.04,
      taskAttributedCostUsd: 0.03,
      busyCpuMs: 28,
      busyMemMiBMs: 2_800,
      maxCpuCoresUsed: 2,
      maxMemoryMiBUsed: 200,
    },
    {
      vmId: "vm-b",
      cpuCapacityCores: 1,
      memoryCapacityMiB: 100,
      provisionedMs: 40,
      provisionedCostUsd: 0.02,
      taskAttributedCostUsd: 0.03,
      busyCpuMs: 10,
      busyMemMiBMs: 500,
      maxCpuCoresUsed: 1,
      maxMemoryMiBUsed: 50,
    },
  ],
};

describe("metrics", () => {
  it("uses nearest-rank percentiles", () => {
    expect(nearestRankPercentile([10, 20, 30, 40], 0.5)).toBe(20);
    expect(nearestRankPercentile([10, 20, 30, 40], 0.95)).toBe(40);
  });

  it("computes response, waiting, execution, and SLO metrics", () => {
    const metrics = calculateMetrics(result);
    expect(metrics.responseTimeMs.mean).toBe(35 / 3);
    expect(metrics.responseTimeMs.p50).toBe(10);
    expect(metrics.waitingTimeMs.mean).toBe(7 / 3);
    expect(metrics.executionTimeMs.mean).toBe(28 / 3);
    expect(metrics.sloViolationRate).toBe(1 / 3);
    expect(metrics.sloViolationRateByPriority.high).toBe(1);
    expect(metrics.taskAttributedCostUsd).toBeCloseTo(0.06);
    expect(metrics.provisionedCostUsd).toBeCloseTo(0.06);
  });

  it("excludes warm-up arrivals and prorates provisioned cost", () => {
    const metrics = calculateMetrics(result, 10);
    expect(metrics.completedTasks).toBe(2);
    expect(metrics.responseTimeMs.mean).toBe(12.5);
    expect(metrics.sloViolationRate).toBe(0);
    expect(metrics.taskAttributedCostUsd).toBeCloseTo(0.05);
    expect(metrics.provisionedCostUsd).toBeCloseTo(0.045);
    expect(metrics.meanFragmentation).toBe(0.5);
    expect(metrics.throughputTasksPerSecond).toBe((2 / 30) * 1000);
  });
});
