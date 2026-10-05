import { FirstFitScheduler } from "./agents/first-fit.js";
import { UtilityScheduler } from "./agents/utility.js";
import { run } from "./core/simulator.js";
import type { SimulationConfig, VmType, WorkloadConfig } from "./core/types.js";

const fleet: VmType[] = [
  {
    id: "general",
    cpuCores: 8,
    memoryMiB: 16_384,
    speedFactor: 1,
    hourlyPriceUsd: 0.24,
    startupDelayMs: 30_000,
  },
  {
    id: "compute",
    cpuCores: 16,
    memoryMiB: 16_384,
    speedFactor: 1.6,
    hourlyPriceUsd: 0.62,
    startupDelayMs: 45_000,
  },
  {
    id: "memory",
    cpuCores: 8,
    memoryMiB: 32_768,
    speedFactor: 0.95,
    hourlyPriceUsd: 0.38,
    startupDelayMs: 40_000,
  },
  {
    id: "spot",
    cpuCores: 4,
    memoryMiB: 8_192,
    speedFactor: 0.9,
    hourlyPriceUsd: 0.08,
    startupDelayMs: 60_000,
  },
];

const workload: WorkloadConfig = {
  arrivalRatePerSecond: 2,
  bursty: true,
  meanDurationMs: 8_000,
  durationLogNormalSigma: 0.8,
  maxCpuCores: 6,
  maxMemoryMiB: 8_192,
};

const baseConfig: Omit<SimulationConfig, "scheduler"> = {
  fleet,
  workload,
  seed: 20539,
  horizonMs: 60_000,
};

const strategies = [
  { name: "First-fit", scheduler: new FirstFitScheduler() },
  { name: "Utility (balanced)", scheduler: new UtilityScheduler({ preset: "balanced" }) },
];
const results = strategies.map((strategy) => ({
  ...strategy,
  result: run({ ...baseConfig, scheduler: strategy.scheduler }),
}));
const totalTasks = (result: (typeof results)[number]["result"]): number =>
  result.completedTasks.length + result.unschedulableTaskIds.length;
const meanRuntimeMs = (result: (typeof results)[number]["result"]): number =>
  result.completedTasks.length === 0
    ? 0
    : result.completedTasks.reduce((sum, task) => sum + task.completedAtMs - task.startedAtMs, 0) /
      result.completedTasks.length;

console.log("Utility-Based Cloud Workload Allocator: Phase 1–2");
console.log(`Seed: ${baseConfig.seed}; workload and fleet are identical across strategies.`);
console.table(
  results.map(({ name, result }) => ({
    strategy: name,
    tasks: totalTasks(result),
    completed: result.completedTasks.length,
    unschedulable: result.unschedulableTaskIds.length,
    meanRuntimeMs: meanRuntimeMs(result).toFixed(1),
    provisionedCostUsd: result.vmUsage
      .reduce((sum, usage) => sum + usage.provisionedCostUsd, 0)
      .toFixed(6),
    taskAttributedCostUsd: result.vmUsage
      .reduce((sum, usage) => sum + usage.taskAttributedCostUsd, 0)
      .toFixed(6),
    simulationEndMs: result.finishedAtMs,
  })),
);

for (const { name, result } of results) {
  console.log(`${name}: per-VM costs and utilization`);
  console.table(
    result.vmUsage.map((usage) => ({
      vm: usage.vmId,
      provisionedCostUsd: usage.provisionedCostUsd.toFixed(6),
      taskAttributedCostUsd: usage.taskAttributedCostUsd.toFixed(6),
      busyCpuMs: usage.busyCpuMs,
      busyMemMiBMs: usage.busyMemMiBMs,
      peakCpu: `${usage.maxCpuCoresUsed}/${usage.cpuCapacityCores}`,
      peakMemoryMiB: `${usage.maxMemoryMiBUsed}/${usage.memoryCapacityMiB}`,
    })),
  );
}
