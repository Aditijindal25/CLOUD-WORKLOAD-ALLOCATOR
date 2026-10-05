import { describe, expect, it } from "vitest";
import type { SimulationResult, Task, VmType } from "../../src/core/types.js";
import { buildTimeline } from "../../apps/dashboard/lib/timeline.js";

const vm: VmType = {
  id: "general",
  cpuCores: 2,
  memoryMiB: 200,
  speedFactor: 1,
  hourlyPriceUsd: 0.2,
  startupDelayMs: 0,
};

const tasks: Task[] = [
  {
    id: "a",
    arrivalTimeMs: 0,
    cpuCores: 1,
    memoryMiB: 100,
    durationMs: 10,
    priority: "normal",
    deadlineMs: 100,
  },
  {
    id: "b",
    arrivalTimeMs: 5,
    cpuCores: 1,
    memoryMiB: 100,
    durationMs: 10,
    priority: "high",
    deadlineMs: 100,
  },
];

const result: SimulationResult = {
  completedTasks: [
    {
      taskId: "a",
      vmId: "vm-0-general",
      arrivalTimeMs: 0,
      deadlineMs: 100,
      priority: "normal",
      startedAtMs: 0,
      completedAtMs: 10,
      attributedCostUsd: 0.0001,
      cpuCores: 1,
      memoryMiB: 100,
      vmCpuCapacityCores: 2,
      vmMemoryCapacityMiB: 200,
      placementFragmentation: 0,
    },
    {
      taskId: "b",
      vmId: "vm-0-general",
      arrivalTimeMs: 5,
      deadlineMs: 100,
      priority: "high",
      startedAtMs: 10,
      completedAtMs: 20,
      attributedCostUsd: 0.0001,
      cpuCores: 1,
      memoryMiB: 100,
      vmCpuCapacityCores: 2,
      vmMemoryCapacityMiB: 200,
      placementFragmentation: 0,
    },
  ],
  unschedulableTaskIds: [],
  eventsProcessed: 6,
  eventTrace: [
    { type: "arrival", timeMs: 0, task: tasks[0]!, sequence: 0 },
    { type: "start", timeMs: 0, taskId: "a", vmId: "vm-0-general", sequence: 1 },
    { type: "arrival", timeMs: 5, task: tasks[1]!, sequence: 2 },
    { type: "completion", timeMs: 10, taskId: "a", vmId: "vm-0-general", sequence: 3 },
    { type: "start", timeMs: 10, taskId: "b", vmId: "vm-0-general", sequence: 4 },
    { type: "completion", timeMs: 20, taskId: "b", vmId: "vm-0-general", sequence: 5 },
  ],
  finishedAtMs: 20,
  vmUsage: [],
};

describe("simulation playback timeline", () => {
  it("reconstructs active VM resource use and queued arrivals from events", () => {
    const timeline = buildTimeline(result, tasks, [vm]);
    expect(timeline).toHaveLength(4);
    expect(timeline.find((point) => point.timeMs === 0)?.vmLoads["vm-0-general"]).toEqual({
      cpuPercent: 50,
      memoryPercent: 50,
    });
    expect(timeline.find((point) => point.timeMs === 5)?.pendingTasks).toBe(1);
    expect(timeline.find((point) => point.timeMs === 10)?.pendingTasks).toBe(0);
    expect(timeline.find((point) => point.timeMs === 10)?.vmLoads["vm-0-general"]).toEqual({
      cpuPercent: 50,
      memoryPercent: 50,
    });
  });

  it("limits chart samples without changing the simulation result", () => {
    expect(buildTimeline(result, tasks, [vm], 2)).toHaveLength(2);
    expect(() => buildTimeline(result, tasks, [vm], 1)).toThrow(RangeError);
  });
});
