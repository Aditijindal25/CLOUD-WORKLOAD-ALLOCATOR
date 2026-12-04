import { describe, expect, it } from "vitest";
import { PredictiveUtilityScheduler } from "../../src/agents/predictive-utility.js";
import { run } from "../../src/core/simulator.js";
import type { Scheduler, SimulationConfig, Task, VmSnapshot, VmType, WorkloadSource } from "../../src/core/types.js";
import type { DurationPredictor } from "../../src/predictors/duration-model.js";

describe("PredictiveUtilityScheduler", () => {
  it("implements the common scheduler contract and leaves true execution duration to the simulator", () => {
    const scheduler: Scheduler = new PredictiveUtilityScheduler({
      predictDurationMs: () => 9_999,
    });
    const vm: VmSnapshot = {
      id: "vm-only",
      status: "ready",
      totalCpuCores: 2,
      freeCpuCores: 2,
      totalMemoryMiB: 2_048,
      freeMemoryMiB: 2_048,
      speedFactor: 1,
      hourlyPriceUsd: 0.2,
      runningTasks: 0,
      queuedWorkMs: 0,
      estimatedStartDelayMs: 0,
    };
    const task: Task = {
      id: "actual-task",
      arrivalTimeMs: 0,
      cpuCores: 1,
      memoryMiB: 512,
      durationMs: 123,
      priority: "normal",
      deadlineMs: 1_000,
    };
    expect(scheduler.chooseVm(task, [vm], 0)).toBe("vm-only");

    const fleet: VmType[] = [{
      id: "only",
      cpuCores: 2,
      memoryMiB: 2_048,
      speedFactor: 1,
      hourlyPriceUsd: 0.2,
      startupDelayMs: 0,
    }];
    const workloadSource: WorkloadSource = { tasks: () => [task] };
    const config: SimulationConfig = {
      fleet,
      scheduler,
      seed: 7,
      horizonMs: 0,
      workload: {
        arrivalRatePerSecond: 0,
        bursty: false,
        meanDurationMs: 1_000,
        durationLogNormalSigma: 0.5,
        maxCpuCores: 2,
        maxMemoryMiB: 2_048,
      },
    };
    const result = run(config, workloadSource);
    const completion = result.completedTasks[0];
    expect(completion).toBeDefined();
    expect(completion!.completedAtMs - completion!.startedAtMs).toBe(123);
  });

  it("supports injected predictors without requiring access to a task duration", () => {
    const predictor: DurationPredictor = { predictDurationMs: () => 500 };
    const scheduler = new PredictiveUtilityScheduler(predictor);
    expect(scheduler.chooseVm({
      id: "t", arrivalTimeMs: 0, cpuCores: 1, memoryMiB: 512, durationMs: 1,
      priority: "normal", deadlineMs: 1_000,
    }, [], 0)).toBeNull();
  });
});