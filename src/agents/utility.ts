import { taskAttributedCostUsd } from "../core/cost.js";
import type { PriorityClass, Scheduler, Task, VmSnapshot } from "../core/types.js";

export type UtilityPreset = "latency-first" | "cost-first" | "balanced";

export interface UtilityWeights {
  latency: number;
  cost: number;
  fragmentation: number;
  sloRisk: number;
}

export interface UtilitySchedulerOptions {
  preset?: UtilityPreset;
  weights?: Partial<UtilityWeights>;
  priorityOverrides?: Partial<Record<PriorityClass, Partial<UtilityWeights>>>;
  normalization?: "minmax" | "fixed";
}

export interface UtilityComponents {
  latency: number;
  cost: number;
  fragmentation: number;
  sloRisk: number;
}

export interface CandidateScore {
  vmId: string;
  score: number;
  normalized: UtilityComponents;
}

export const FIXED_REFERENCE_SCALES: UtilityComponents = {
  latency: 10_000,
  cost: 0.01,
  fragmentation: 1,
  sloRisk: 1,
};

const PRESETS: Record<UtilityPreset, UtilityWeights> = {
  "latency-first": { latency: 0.7, cost: 0.1, fragmentation: 0.1, sloRisk: 0.1 },
  "cost-first": { latency: 0.1, cost: 0.7, fragmentation: 0.1, sloRisk: 0.1 },
  balanced: { latency: 0.25, cost: 0.25, fragmentation: 0.25, sloRisk: 0.25 },
};

const COMPONENT_NAMES: (keyof UtilityComponents)[] = [
  "latency",
  "cost",
  "fragmentation",
  "sloRisk",
];

export function normalizeCandidateValues(values: readonly number[]): number[] {
  if (values.length < 2) return values.map(() => 0);
  const minimum = Math.min(...values);
  const maximum = Math.max(...values);
  if (maximum === minimum) return values.map(() => 0);
  return values.map((value) => (value - minimum) / (maximum - minimum));
}

function rawComponents(task: Task, vm: VmSnapshot, nowMs: number): UtilityComponents {
  const runtimeMs = Math.ceil(task.durationMs / vm.speedFactor);
  const remainingSlackMs = task.arrivalTimeMs + task.deadlineMs - nowMs;
  const sloRisk =
    remainingSlackMs <= 0 ? 1 : Math.min(1, Math.max(0, runtimeMs / remainingSlackMs));
  const cpuLeftoverRatio = (vm.freeCpuCores - task.cpuCores) / vm.totalCpuCores;
  const memoryLeftoverRatio = (vm.freeMemoryMiB - task.memoryMiB) / vm.totalMemoryMiB;
  return {
    latency: runtimeMs,
    cost: taskAttributedCostUsd(task, runtimeMs, vm),
    fragmentation: Math.min(1, Math.max(0, Math.abs(cpuLeftoverRatio - memoryLeftoverRatio))),
    sloRisk,
  };
}

function normalizeWeights(weights: UtilityWeights): UtilityWeights {
  const values = Object.values(weights);
  if (values.some((value) => !Number.isFinite(value) || value < 0)) {
    throw new RangeError("utility weights must be finite and non-negative");
  }
  const total = values.reduce((sum, value) => sum + value, 0);
  if (total === 0) throw new RangeError("at least one utility weight must be positive");
  return {
    latency: weights.latency / total,
    cost: weights.cost / total,
    fragmentation: weights.fragmentation / total,
    sloRisk: weights.sloRisk / total,
  };
}

export function scoreCandidates(
  task: Task,
  candidates: readonly VmSnapshot[],
  nowMs: number,
  weights: UtilityWeights,
  normalization: "minmax" | "fixed" = "minmax",
): CandidateScore[] {
  if (candidates.length === 0) return [];
  const normalizedWeights = normalizeWeights(weights);
  const raw = candidates.map((vm) => rawComponents(task, vm, nowMs));
  const normalizedByComponent = Object.fromEntries(
    COMPONENT_NAMES.map((component) => {
      const values = raw.map((value) => value[component]);
      return [
        component,
        normalization === "fixed"
          ? values.map((value) =>
              Math.min(1, Math.max(0, value / FIXED_REFERENCE_SCALES[component])),
            )
          : normalizeCandidateValues(values),
      ];
    }),
  ) as Record<keyof UtilityComponents, number[]>;

  return candidates.map((vm, index) => {
    const normalized: UtilityComponents = {
      latency: normalizedByComponent.latency[index] ?? 0,
      cost: normalizedByComponent.cost[index] ?? 0,
      fragmentation: normalizedByComponent.fragmentation[index] ?? 0,
      sloRisk: normalizedByComponent.sloRisk[index] ?? 0,
    };
    const penalty =
      normalized.latency * normalizedWeights.latency +
      normalized.cost * normalizedWeights.cost +
      normalized.fragmentation * normalizedWeights.fragmentation +
      normalized.sloRisk * normalizedWeights.sloRisk;
    return { vmId: vm.id, score: -penalty, normalized };
  });
}

export class UtilityScheduler implements Scheduler {
  private readonly preset: UtilityPreset;
  private readonly weights: UtilitySchedulerOptions["weights"];
  private readonly priorityOverrides: UtilitySchedulerOptions["priorityOverrides"];
  private readonly normalization: "minmax" | "fixed";

  constructor(options: UtilitySchedulerOptions = {}) {
    this.preset = options.preset ?? "balanced";
    this.weights = options.weights;
    this.priorityOverrides = options.priorityOverrides;
    this.normalization = options.normalization ?? "minmax";
  }

  weightsFor(priority: PriorityClass): UtilityWeights {
    const base = { ...PRESETS[this.preset], ...this.weights };
    return normalizeWeights({ ...base, ...this.priorityOverrides?.[priority] });
  }

  chooseVm(task: Task, candidates: readonly VmSnapshot[], nowMs: number): string | null {
    const scores = scoreCandidates(
      task,
      candidates,
      nowMs,
      this.weightsFor(task.priority),
      this.normalization,
    );
    let best: CandidateScore | undefined;
    for (const score of scores) {
      if (
        !best ||
        score.score > best.score ||
        (score.score === best.score && score.vmId < best.vmId)
      ) {
        best = score;
      }
    }
    return best?.vmId ?? null;
  }
}

export { PRESETS as UTILITY_PRESETS };
