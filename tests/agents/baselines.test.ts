import { describe, expect, it } from "vitest";
import {
  BestFitScheduler,
  KubernetesFilterScoreScheduler,
  LeastLoadedScheduler,
  PowerOfTwoChoicesScheduler,
  RoundRobinScheduler,
  SeededRandomScheduler,
} from "../../src/agents/baselines.js";
import type { Scheduler, Task, VmSnapshot } from "../../src/core/types.js";

const task: Task = {
  id: "baseline-task",
  arrivalTimeMs: 0,
  cpuCores: 2,
  memoryMiB: 512,
  durationMs: 100,
  priority: "normal",
  deadlineMs: 500,
};

const candidates: VmSnapshot[] = [
  {
    id: "vm-a",
    status: "ready",
    totalCpuCores: 4,
    freeCpuCores: 4,
    totalMemoryMiB: 1_024,
    freeMemoryMiB: 1_024,
    speedFactor: 1,
    hourlyPriceUsd: 0.1,
    runningTasks: 0,
    queuedWorkMs: 0,
    estimatedStartDelayMs: 0,
  },
  {
    id: "vm-b",
    status: "ready",
    totalCpuCores: 8,
    freeCpuCores: 6,
    totalMemoryMiB: 2_048,
    freeMemoryMiB: 1_536,
    speedFactor: 1,
    hourlyPriceUsd: 0.2,
    runningTasks: 1,
    queuedWorkMs: 100,
    estimatedStartDelayMs: 50,
  },
  {
    id: "vm-c",
    status: "ready",
    totalCpuCores: 8,
    freeCpuCores: 8,
    totalMemoryMiB: 4_096,
    freeMemoryMiB: 4_096,
    speedFactor: 1,
    hourlyPriceUsd: 0.3,
    runningTasks: 0,
    queuedWorkMs: 0,
    estimatedStartDelayMs: 0,
  },
];

describe("baseline schedulers", () => {
  it("makes seeded random choices reproducibly", () => {
    const first: Scheduler = new SeededRandomScheduler(42);
    const second: Scheduler = new SeededRandomScheduler(42);
    expect(Array.from({ length: 10 }, () => first.chooseVm(task, candidates, 0))).toEqual(
      Array.from({ length: 10 }, () => second.chooseVm(task, candidates, 0)),
    );
  });

  it("round-robins through sorted candidate IDs", () => {
    const scheduler: Scheduler = new RoundRobinScheduler();
    expect([
      scheduler.chooseVm(task, candidates, 0),
      scheduler.chooseVm(task, candidates, 0),
      scheduler.chooseVm(task, candidates, 0),
    ]).toEqual(["vm-a", "vm-b", "vm-c"]);
  });

  it("returns no assignment for empty candidates", () => {
    const schedulers: Scheduler[] = [
      new LeastLoadedScheduler(),
      new BestFitScheduler(),
      new PowerOfTwoChoicesScheduler(3),
      new KubernetesFilterScoreScheduler(),
    ];
    for (const scheduler of schedulers) expect(scheduler.chooseVm(task, [], 0)).toBeNull();
  });
});
