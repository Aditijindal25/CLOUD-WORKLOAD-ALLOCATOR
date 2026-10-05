import { describe, expect, it } from "vitest";
import { FirstFitScheduler } from "../../src/agents/first-fit.js";
import { UtilityScheduler } from "../../src/agents/utility.js";
import { run } from "../../src/core/simulator.js";
import type {
  Scheduler,
  SimulationConfig,
  Task,
  VmSnapshot,
  VmType,
  WorkloadConfig,
  WorkloadSource,
} from "../../src/core/types.js";
import { SyntheticWorkload } from "../../src/workload/synthetic.js";

const vmTypes: VmType[] = [
  {
    id: "small",
    cpuCores: 4,
    memoryMiB: 2_048,
    speedFactor: 1,
    hourlyPriceUsd: 0.1,
    startupDelayMs: 0,
  },
  {
    id: "large",
    cpuCores: 8,
    memoryMiB: 8_192,
    speedFactor: 1.5,
    hourlyPriceUsd: 0.3,
    startupDelayMs: 0,
  },
];

const workload: WorkloadConfig = {
  arrivalRatePerSecond: 3,
  bursty: true,
  meanDurationMs: 1_500,
  durationLogNormalSigma: 0.6,
  maxCpuCores: 6,
  maxMemoryMiB: 2_048,
};

function makeConfig(seed: number): SimulationConfig {
  return { fleet: vmTypes, workload, scheduler: new UtilityScheduler(), seed, horizonMs: 5_000 };
}

describe("run", () => {
  it("produces an identical event trace for the same seed", () => {
    const first = run(makeConfig(42));
    const second = run(makeConfig(42));
    expect(first.eventTrace).toEqual(second.eventTrace);
    expect(first.completedTasks).toEqual(second.completedTasks);
    expect(first.vmUsage).toEqual(second.vmUsage);
    expect(first.eventTrace.every((event) => Number.isSafeInteger(event.timeMs))).toBe(true);
  });

  it("dispatches only to VMs with enough CPU and memory", () => {
    const result = run(makeConfig(19));
    for (const usage of result.vmUsage) {
      expect(usage.maxCpuCoresUsed).toBeLessThanOrEqual(usage.cpuCapacityCores);
      expect(usage.maxMemoryMiBUsed).toBeLessThanOrEqual(usage.memoryCapacityMiB);
    }
  });

  it("accounts for tasks that exceed every VM's resource capacity", () => {
    const config = makeConfig(31);
    const constrainedConfig: SimulationConfig = {
      ...config,
      workload: { ...config.workload, maxMemoryMiB: 16_384 },
    };
    const generatedCount = [
      ...new SyntheticWorkload(constrainedConfig.workload, constrainedConfig.seed).tasks(
        constrainedConfig.horizonMs,
      ),
    ].length;
    const result = run(constrainedConfig);

    expect(result.completedTasks.length + result.unschedulableTaskIds.length).toBe(generatedCount);
    expect(result.unschedulableTaskIds.length).toBeGreaterThan(0);
  });

  it.each(["fifo", "backfill"] as const)("applies the %s pending-task policy", (queuePolicy) => {
    const tasks: Task[] = [
      {
        id: "running",
        arrivalTimeMs: 0,
        cpuCores: 2,
        memoryMiB: 2_048,
        durationMs: 1_000,
        priority: "normal",
        deadlineMs: 2_000,
      },
      {
        id: "blocked-head",
        arrivalTimeMs: 10,
        cpuCores: 3,
        memoryMiB: 1_024,
        durationMs: 1_000,
        priority: "normal",
        deadlineMs: 2_000,
      },
      {
        id: "fits-behind",
        arrivalTimeMs: 20,
        cpuCores: 2,
        memoryMiB: 2_048,
        durationMs: 1_000,
        priority: "normal",
        deadlineMs: 2_000,
      },
    ];
    const source: WorkloadSource = { tasks: () => tasks };
    const queueConfig: SimulationConfig = {
      ...makeConfig(7),
      fleet: [
        {
          id: "queue-vm",
          cpuCores: 4,
          memoryMiB: 4_096,
          speedFactor: 1,
          hourlyPriceUsd: 0.4,
          startupDelayMs: 0,
        },
      ],
      workload: { ...workload, maxCpuCores: 4, maxMemoryMiB: 4_096 },
      queuePolicy,
    };
    const result = run(queueConfig, source);
    const backfilledStart = result.eventTrace.find(
      (event) => event.type === "start" && event.taskId === "fits-behind",
    );

    expect(backfilledStart?.timeMs).toBe(queuePolicy === "backfill" ? 20 : 2_000);
  });

  it("reports provisioned and task-attributed costs consistently", () => {
    const task: Task = {
      id: "cost-task",
      arrivalTimeMs: 0,
      cpuCores: 2,
      memoryMiB: 2_048,
      durationMs: 1_000,
      priority: "normal",
      deadlineMs: 2_000,
    };
    const source: WorkloadSource = { tasks: () => [task] };
    const config: SimulationConfig = {
      ...makeConfig(2),
      fleet: [
        {
          id: "cost-vm",
          cpuCores: 4,
          memoryMiB: 4_096,
          speedFactor: 1,
          hourlyPriceUsd: 0.36,
          startupDelayMs: 0,
        },
      ],
    };
    const result = run(config, source);
    const vm = result.vmUsage[0];

    expect(result.completedTasks[0]?.attributedCostUsd).toBeCloseTo(0.00005);
    expect(vm?.taskAttributedCostUsd).toBe(result.completedTasks[0]?.attributedCostUsd);
    expect(vm?.provisionedCostUsd).toBeCloseTo((vm!.provisionedMs * 0.36) / 3_600_000);
  });

  it("passes nowMs and queue/load fields in feasible VM snapshots", () => {
    const task: Task = {
      id: "contract-task",
      arrivalTimeMs: 123,
      cpuCores: 1,
      memoryMiB: 128,
      durationMs: 50,
      priority: "normal",
      deadlineMs: 1_000,
    };
    const source: WorkloadSource = { tasks: () => [task] };
    let observedNowMs: number | undefined;
    let observedCandidate: VmSnapshot | undefined;
    const scheduler: Scheduler = {
      chooseVm(_task, candidates, nowMs) {
        observedNowMs = nowMs;
        observedCandidate = candidates[0];
        return observedCandidate?.id ?? null;
      },
    };
    run({ ...makeConfig(4), scheduler }, source);

    expect(observedNowMs).toBe(123);
    expect(observedCandidate).toMatchObject({
      status: "ready",
      runningTasks: 0,
      queuedWorkMs: 0,
      estimatedStartDelayMs: 0,
    });
  });
});
