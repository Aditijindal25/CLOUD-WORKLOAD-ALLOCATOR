import { describe, expect, it } from "vitest";
import {
  normalizeCandidateValues,
  scoreCandidates,
  UtilityScheduler,
} from "../../src/agents/utility.js";
import type { Task, VmSnapshot } from "../../src/core/types.js";

const task: Task = {
  id: "utility-task",
  arrivalTimeMs: 0,
  cpuCores: 2,
  memoryMiB: 2_048,
  durationMs: 1_000,
  priority: "normal",
  deadlineMs: 10_000,
};

function candidate(id: string, overrides: Partial<VmSnapshot> = {}): VmSnapshot {
  return {
    id,
    status: "ready",
    totalCpuCores: 8,
    freeCpuCores: 8,
    totalMemoryMiB: 8_192,
    freeMemoryMiB: 8_192,
    speedFactor: 1,
    hourlyPriceUsd: 0.4,
    runningTasks: 0,
    queuedWorkMs: 0,
    estimatedStartDelayMs: 0,
    ...overrides,
  };
}

describe("utility scheduler", () => {
  it("normalizes a singleton and all-equal values to zero", () => {
    expect(normalizeCandidateValues([4])).toEqual([0]);
    expect(normalizeCandidateValues([7, 7, 7])).toEqual([0, 0, 0]);
  });

  it("min-max normalizes values across the candidates", () => {
    expect(normalizeCandidateValues([10, 20, 30])).toEqual([0, 0.5, 1]);
  });

  it("latency-first selects the faster VM when other terms are equal", () => {
    const candidates = [
      candidate("slow", { speedFactor: 1, hourlyPriceUsd: 0.4 }),
      candidate("fast", { speedFactor: 2, hourlyPriceUsd: 0.4 }),
    ];
    expect(new UtilityScheduler({ preset: "latency-first" }).chooseVm(task, candidates, 0)).toBe(
      "fast",
    );
  });

  it("cost-first selects the cheaper VM when other terms are equal", () => {
    const candidates = [
      candidate("expensive", { hourlyPriceUsd: 0.8 }),
      candidate("cheap", { hourlyPriceUsd: 0.2 }),
    ];
    expect(new UtilityScheduler({ preset: "cost-first" }).chooseVm(task, candidates, 0)).toBe(
      "cheap",
    );
  });

  it("applies priority-class weight overrides", () => {
    const scheduler = new UtilityScheduler({
      preset: "balanced",
      priorityOverrides: { high: { latency: 1, cost: 0, fragmentation: 0, sloRisk: 0 } },
    });
    const candidates = [
      candidate("slow", { speedFactor: 1, hourlyPriceUsd: 0.1 }),
      candidate("fast", { speedFactor: 2, hourlyPriceUsd: 0.9 }),
    ];
    expect(scheduler.chooseVm({ ...task, priority: "high" }, candidates, 0)).toBe("fast");
    expect(scheduler.weightsFor("high")).toEqual({
      latency: 1,
      cost: 0,
      fragmentation: 0,
      sloRisk: 0,
    });
  });

  it("breaks exact score ties by lowest VM id and returns null for no candidates", () => {
    const candidates = [candidate("vm-z"), candidate("vm-a")];
    expect(new UtilityScheduler({ preset: "balanced" }).chooseVm(task, candidates, 0)).toBe("vm-a");
    expect(new UtilityScheduler().chooseVm(task, [], 0)).toBeNull();
  });

  it("scores normalized components within zero and one", () => {
    const scores = scoreCandidates(
      task,
      [candidate("vm-a", { speedFactor: 1 }), candidate("vm-b", { speedFactor: 2 })],
      0,
      { latency: 1, cost: 1, fragmentation: 1, sloRisk: 1 },
    );
    for (const score of scores) {
      for (const value of Object.values(score.normalized)) {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
      }
    }
  });
});
