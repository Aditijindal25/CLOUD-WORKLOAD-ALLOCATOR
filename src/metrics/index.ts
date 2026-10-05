import type { PriorityClass, SimulationResult, TaskCompletion } from "../core/types.js";

export interface Metrics {
  warmupMs: number;
  measuredDurationMs: number;
  completedTasks: number;
  responseTimeMs: { mean: number; p50: number; p95: number; p99: number };
  waitingTimeMs: { mean: number; p50: number; p95: number; p99: number };
  executionTimeMs: { mean: number; p50: number; p95: number; p99: number };
  taskAttributedCostUsd: number;
  provisionedCostUsd: number;
  sloViolationRate: number;
  sloViolationRateByPriority: Record<PriorityClass, number>;
  cpuUtilizationMean: number;
  cpuUtilizationVariance: number;
  memoryUtilizationMean: number;
  memoryUtilizationVariance: number;
  meanFragmentation: number;
  throughputTasksPerSecond: number;
}

export function nearestRankPercentile(values: readonly number[], percentile: number): number {
  if (values.length === 0) return 0;
  if (!(percentile >= 0 && percentile <= 1)) throw new RangeError("percentile must be in [0, 1]");
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.max(0, Math.ceil(percentile * sorted.length) - 1)] ?? 0;
}

function summarize(values: readonly number[]): Metrics["responseTimeMs"] {
  if (values.length === 0) return { mean: 0, p50: 0, p95: 0, p99: 0 };
  return {
    mean: values.reduce((sum, value) => sum + value, 0) / values.length,
    p50: nearestRankPercentile(values, 0.5),
    p95: nearestRankPercentile(values, 0.95),
    p99: nearestRankPercentile(values, 0.99),
  };
}

function meanAndVariance(values: readonly number[]): { mean: number; variance: number } {
  if (values.length === 0) return { mean: 0, variance: 0 };
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
  return { mean, variance };
}

export function calculateMetrics(result: SimulationResult, warmupMs = 0): Metrics {
  if (!Number.isFinite(warmupMs) || warmupMs < 0)
    throw new RangeError("warmupMs must be non-negative");
  const measuredDurationMs = Math.max(0, result.finishedAtMs - warmupMs);
  const tasks = result.completedTasks.filter((task) => task.arrivalTimeMs >= warmupMs);
  const responseTimes = tasks.map((task) => task.completedAtMs - task.arrivalTimeMs);
  const waitingTimes = tasks.map((task) => task.startedAtMs - task.arrivalTimeMs);
  const executionTimes = tasks.map((task) => task.completedAtMs - task.startedAtMs);
  const priorityClasses: PriorityClass[] = ["low", "normal", "high"];
  const violations = (values: readonly TaskCompletion[]): number =>
    values.length === 0
      ? 0
      : values.filter((task) => task.completedAtMs - task.arrivalTimeMs > task.deadlineMs).length /
        values.length;
  const cpuByVm = new Map(result.vmUsage.map((vm) => [vm.vmId, 0]));
  const memoryByVm = new Map(result.vmUsage.map((vm) => [vm.vmId, 0]));

  for (const task of result.completedTasks) {
    const overlapMs = Math.max(
      0,
      Math.min(task.completedAtMs, result.finishedAtMs) - Math.max(task.startedAtMs, warmupMs),
    );
    cpuByVm.set(task.vmId, (cpuByVm.get(task.vmId) ?? 0) + task.cpuCores * overlapMs);
    memoryByVm.set(task.vmId, (memoryByVm.get(task.vmId) ?? 0) + task.memoryMiB * overlapMs);
  }

  const cpuUtilizations = result.vmUsage.map((vm) =>
    measuredDurationMs === 0
      ? 0
      : (cpuByVm.get(vm.vmId) ?? 0) / (vm.cpuCapacityCores * measuredDurationMs),
  );
  const memoryUtilizations = result.vmUsage.map((vm) =>
    measuredDurationMs === 0
      ? 0
      : (memoryByVm.get(vm.vmId) ?? 0) / (vm.memoryCapacityMiB * measuredDurationMs),
  );
  const cpuStats = meanAndVariance(cpuUtilizations);
  const memoryStats = meanAndVariance(memoryUtilizations);
  const byPriority = Object.fromEntries(
    priorityClasses.map((priority) => [
      priority,
      violations(tasks.filter((task) => task.priority === priority)),
    ]),
  ) as Record<PriorityClass, number>;
  const provisionedCostUsd = result.vmUsage.reduce((sum, vm) => {
    const measuredMs = Math.max(0, vm.provisionedMs - warmupMs);
    return (
      sum + (vm.provisionedMs === 0 ? 0 : (vm.provisionedCostUsd * measuredMs) / vm.provisionedMs)
    );
  }, 0);

  return {
    warmupMs,
    measuredDurationMs,
    completedTasks: tasks.length,
    responseTimeMs: summarize(responseTimes),
    waitingTimeMs: summarize(waitingTimes),
    executionTimeMs: summarize(executionTimes),
    taskAttributedCostUsd: result.completedTasks.reduce((sum, task) => {
      const executionMs = task.completedAtMs - task.startedAtMs;
      if (executionMs <= 0) return sum;
      const measuredExecutionMs = Math.max(
        0,
        Math.min(task.completedAtMs, result.finishedAtMs) - Math.max(task.startedAtMs, warmupMs),
      );
      return sum + (task.attributedCostUsd * measuredExecutionMs) / executionMs;
    }, 0),
    provisionedCostUsd,
    sloViolationRate: violations(tasks),
    sloViolationRateByPriority: byPriority,
    cpuUtilizationMean: cpuStats.mean,
    cpuUtilizationVariance: cpuStats.variance,
    memoryUtilizationMean: memoryStats.mean,
    memoryUtilizationVariance: memoryStats.variance,
    meanFragmentation:
      tasks.length === 0
        ? 0
        : tasks.reduce((sum, task) => sum + task.placementFragmentation, 0) / tasks.length,
    throughputTasksPerSecond:
      measuredDurationMs === 0 ? 0 : (tasks.length * 1000) / measuredDurationMs,
  };
}
