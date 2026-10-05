import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  BestFitScheduler,
  KubernetesFilterScoreScheduler,
  LeastLoadedScheduler,
  PowerOfTwoChoicesScheduler,
  RoundRobinScheduler,
  SeededRandomScheduler,
} from "../agents/baselines.js";
import { FirstFitScheduler } from "../agents/first-fit.js";
import { UtilityScheduler, type UtilityWeights } from "../agents/utility.js";
import { run } from "../core/simulator.js";
import type {
  Scheduler,
  SimulationConfig,
  SimulationResult,
  VmType,
  WorkloadConfig,
  WorkloadSource,
} from "../core/types.js";
import { calculateMetrics, type Metrics } from "../metrics/index.js";
import { SyntheticWorkload } from "../workload/synthetic.js";
import { estimateMean, pairedTTest } from "./statistics.js";

export type QueuePolicy = "fifo" | "backfill";
export type ExperimentKind = "baseline" | "weight-sweep" | "ablation" | "sensitivity";

export interface ExperimentRow {
  kind: ExperimentKind;
  scenario: string;
  loadTarget: number;
  queuePolicy: QueuePolicy;
  seed: number;
  scheduler: string;
  taskCount: number;
  metrics: Metrics;
}

export interface ExperimentSettings {
  seeds?: readonly number[];
  loadTargets?: readonly number[];
  queuePolicies?: readonly QueuePolicy[];
  minimumTasks?: number;
  horizonMs?: number;
  warmupFraction?: number;
  includeSensitivity?: boolean;
  outputDirectory?: string;
  quiet?: boolean;
}

export interface HarnessOutput {
  raw: ExperimentRow[];
  aggregated: unknown[];
  pairedComparisons: unknown[];
  pareto: unknown[];
}

export const BASE_FLEET: readonly VmType[] = [
  {
    id: "general",
    cpuCores: 16,
    memoryMiB: 32_768,
    speedFactor: 1,
    hourlyPriceUsd: 0.24,
    startupDelayMs: 0,
  },
  {
    id: "compute",
    cpuCores: 16,
    memoryMiB: 16_384,
    speedFactor: 1.6,
    hourlyPriceUsd: 0.62,
    startupDelayMs: 0,
  },
  {
    id: "memory",
    cpuCores: 8,
    memoryMiB: 65_536,
    speedFactor: 0.95,
    hourlyPriceUsd: 0.38,
    startupDelayMs: 0,
  },
  {
    id: "spot",
    cpuCores: 8,
    memoryMiB: 16_384,
    speedFactor: 0.9,
    hourlyPriceUsd: 0.08,
    startupDelayMs: 0,
  },
  {
    id: "general",
    cpuCores: 16,
    memoryMiB: 32_768,
    speedFactor: 1,
    hourlyPriceUsd: 0.24,
    startupDelayMs: 0,
  },
  {
    id: "compute",
    cpuCores: 16,
    memoryMiB: 16_384,
    speedFactor: 1.6,
    hourlyPriceUsd: 0.62,
    startupDelayMs: 0,
  },
  {
    id: "general",
    cpuCores: 16,
    memoryMiB: 32_768,
    speedFactor: 1,
    hourlyPriceUsd: 0.24,
    startupDelayMs: 0,
  },
  {
    id: "memory",
    cpuCores: 8,
    memoryMiB: 65_536,
    speedFactor: 0.95,
    hourlyPriceUsd: 0.38,
    startupDelayMs: 0,
  },
];

const WORKLOAD_TEMPLATE: Omit<WorkloadConfig, "arrivalRatePerSecond" | "bursty"> = {
  meanDurationMs: 1_000,
  durationLogNormalSigma: 0.7,
  maxCpuCores: 8,
  maxMemoryMiB: 8_192,
};

interface SchedulerDefinition {
  name: string;
  create(seed: number): Scheduler;
}

const BASE_SCHEDULERS: readonly SchedulerDefinition[] = [
  { name: "first-fit", create: () => new FirstFitScheduler() },
  { name: "random", create: (seed) => new SeededRandomScheduler(seed) },
  { name: "round-robin", create: () => new RoundRobinScheduler() },
  { name: "least-loaded", create: () => new LeastLoadedScheduler() },
  { name: "best-fit", create: () => new BestFitScheduler() },
  { name: "power-of-two", create: (seed) => new PowerOfTwoChoicesScheduler(seed) },
  { name: "kubernetes-filter-score", create: () => new KubernetesFilterScoreScheduler() },
  {
    name: "utility-latency-first",
    create: () => new UtilityScheduler({ preset: "latency-first" }),
  },
  { name: "utility-cost-first", create: () => new UtilityScheduler({ preset: "cost-first" }) },
  { name: "utility-balanced", create: () => new UtilityScheduler({ preset: "balanced" }) },
];

const SWEEP_WEIGHTS: { name: string; weights: UtilityWeights }[] = [
  { name: "latency-70", weights: { latency: 0.7, cost: 0.1, fragmentation: 0.1, sloRisk: 0.1 } },
  { name: "latency-40", weights: { latency: 0.4, cost: 0.2, fragmentation: 0.2, sloRisk: 0.2 } },
  { name: "balanced", weights: { latency: 0.25, cost: 0.25, fragmentation: 0.25, sloRisk: 0.25 } },
  { name: "cost-40", weights: { latency: 0.2, cost: 0.4, fragmentation: 0.2, sloRisk: 0.2 } },
  { name: "cost-70", weights: { latency: 0.1, cost: 0.7, fragmentation: 0.1, sloRisk: 0.1 } },
];

const METRIC_KEYS = [
  "responseMeanMs",
  "responseP50Ms",
  "responseP95Ms",
  "responseP99Ms",
  "waitingMeanMs",
  "waitingP50Ms",
  "waitingP95Ms",
  "waitingP99Ms",
  "executionMeanMs",
  "executionP50Ms",
  "executionP95Ms",
  "executionP99Ms",
  "taskAttributedCostUsd",
  "provisionedCostUsd",
  "sloViolationRate",
  "sloViolationRateLow",
  "sloViolationRateNormal",
  "sloViolationRateHigh",
  "cpuUtilizationMean",
  "cpuUtilizationVariance",
  "memoryUtilizationMean",
  "memoryUtilizationVariance",
  "meanFragmentation",
  "throughputTasksPerSecond",
  "completedTasks",
] as const;

type MetricKey = (typeof METRIC_KEYS)[number];

function metricValue(metrics: Metrics, key: MetricKey): number {
  const values: Record<MetricKey, number> = {
    responseMeanMs: metrics.responseTimeMs.mean,
    responseP50Ms: metrics.responseTimeMs.p50,
    responseP95Ms: metrics.responseTimeMs.p95,
    responseP99Ms: metrics.responseTimeMs.p99,
    waitingMeanMs: metrics.waitingTimeMs.mean,
    waitingP50Ms: metrics.waitingTimeMs.p50,
    waitingP95Ms: metrics.waitingTimeMs.p95,
    waitingP99Ms: metrics.waitingTimeMs.p99,
    executionMeanMs: metrics.executionTimeMs.mean,
    executionP50Ms: metrics.executionTimeMs.p50,
    executionP95Ms: metrics.executionTimeMs.p95,
    executionP99Ms: metrics.executionTimeMs.p99,
    taskAttributedCostUsd: metrics.taskAttributedCostUsd,
    provisionedCostUsd: metrics.provisionedCostUsd,
    sloViolationRate: metrics.sloViolationRate,
    sloViolationRateLow: metrics.sloViolationRateByPriority.low,
    sloViolationRateNormal: metrics.sloViolationRateByPriority.normal,
    sloViolationRateHigh: metrics.sloViolationRateByPriority.high,
    cpuUtilizationMean: metrics.cpuUtilizationMean,
    cpuUtilizationVariance: metrics.cpuUtilizationVariance,
    memoryUtilizationMean: metrics.memoryUtilizationMean,
    memoryUtilizationVariance: metrics.memoryUtilizationVariance,
    meanFragmentation: metrics.meanFragmentation,
    throughputTasksPerSecond: metrics.throughputTasksPerSecond,
    completedTasks: metrics.completedTasks,
  };
  return values[key];
}

function schedulerSeed(seed: number, name: string): number {
  let hash = seed >>> 0;
  for (const character of name) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619) >>> 0;
  return hash;
}

function mixFleet(name: "base" | "compute-heavy" | "memory-heavy"): VmType[] {
  if (name === "base") return [...BASE_FLEET];
  const types =
    name === "compute-heavy"
      ? [
          BASE_FLEET[1],
          BASE_FLEET[1],
          BASE_FLEET[1],
          BASE_FLEET[1],
          BASE_FLEET[0],
          BASE_FLEET[0],
          BASE_FLEET[2],
          BASE_FLEET[3],
        ]
      : [
          BASE_FLEET[2],
          BASE_FLEET[2],
          BASE_FLEET[2],
          BASE_FLEET[2],
          BASE_FLEET[0],
          BASE_FLEET[0],
          BASE_FLEET[1],
          BASE_FLEET[3],
        ];
  return types.filter((type): type is VmType => type !== undefined);
}

function averageCpuDemand(config: typeof WORKLOAD_TEMPLATE): number {
  return (config.maxCpuCores + 1) / 2;
}

function averageArrivalMultiplier(horizonMs: number, bursty: boolean): number {
  if (!bursty) return 1;
  const samples = Math.max(1, Math.ceil(horizonMs / 1000));
  let total = 0;
  for (let sample = 0; sample < samples; sample += 1) {
    const secondsOfDay = sample;
    const dailyFactor =
      0.55 + 0.45 * (1 + Math.sin((2 * Math.PI * (secondsOfDay - 28_800)) / 86_400));
    const spikeFactor = secondsOfDay >= 43_200 && secondsOfDay < 43_800 ? 3 : 1;
    total += dailyFactor * spikeFactor;
  }
  return total / samples;
}

export function calibratedWorkload(
  loadTarget: number,
  seed: number,
  fleet: readonly VmType[] = BASE_FLEET,
  bursty = true,
  minimumTasks = 2_500,
  initialHorizonMs = 120_000,
): {
  config: WorkloadConfig;
  horizonMs: number;
  tasks: readonly import("../core/types.js").Task[];
} {
  if (!(loadTarget > 0 && loadTarget < 1))
    throw new RangeError("loadTarget must be between 0 and 1");
  const effectiveCapacity = fleet.reduce((sum, vm) => sum + vm.cpuCores * vm.speedFactor, 0);
  let horizonMs = initialHorizonMs;
  let config: WorkloadConfig;
  let tasks: import("../core/types.js").Task[];
  do {
    const arrivalRatePerSecond =
      (loadTarget * effectiveCapacity * 1000) /
      (averageCpuDemand(WORKLOAD_TEMPLATE) *
        WORKLOAD_TEMPLATE.meanDurationMs *
        averageArrivalMultiplier(horizonMs, bursty));
    config = { ...WORKLOAD_TEMPLATE, arrivalRatePerSecond, bursty };
    tasks = [...new SyntheticWorkload(config, seed).tasks(horizonMs)];
    if (tasks.length >= minimumTasks) break;
    horizonMs *= 2;
    if (!Number.isSafeInteger(horizonMs))
      throw new RangeError("could not reach minimum task count safely");
  } while (true);
  return { config, horizonMs, tasks };
}

class FixedWorkload implements WorkloadSource {
  constructor(private readonly fixedTasks: readonly import("../core/types.js").Task[]) {}
  tasks(): Iterable<import("../core/types.js").Task> {
    return this.fixedTasks;
  }
}

export function runOne(
  schedulerName: string,
  scheduler: Scheduler,
  seed: number,
  loadTarget: number,
  queuePolicy: QueuePolicy,
  tasks: readonly import("../core/types.js").Task[],
  workload: WorkloadConfig,
  horizonMs: number,
  fleet: readonly VmType[] = BASE_FLEET,
  warmupFraction = 0.1,
): ExperimentRow {
  const config: SimulationConfig = {
    fleet,
    workload,
    scheduler,
    seed,
    horizonMs,
    queuePolicy,
  };
  const result = run(config, new FixedWorkload(tasks));
  return {
    kind: "baseline",
    scenario: "base",
    loadTarget,
    queuePolicy,
    seed,
    scheduler: schedulerName,
    taskCount: tasks.length,
    metrics: calculateMetrics(result, Math.floor(horizonMs * warmupFraction)),
  };
}

function aggregate(rows: readonly ExperimentRow[]): unknown[] {
  const groupMap = new Map<string, ExperimentRow[]>();
  for (const row of rows) {
    const key = [row.kind, row.scenario, row.loadTarget, row.queuePolicy, row.scheduler].join("|");
    const group = groupMap.get(key) ?? [];
    group.push(row);
    groupMap.set(key, group);
  }
  return [...groupMap].map(([key, group]) => {
    const [kind, scenario, loadTarget, queuePolicy, scheduler] = key.split("|");
    const metricEstimates = Object.fromEntries(
      METRIC_KEYS.map((metric) => [
        metric,
        estimateMean(group.map((row) => metricValue(row.metrics, metric))),
      ]),
    );
    return {
      kind,
      scenario,
      loadTarget: Number(loadTarget),
      queuePolicy,
      scheduler,
      seeds: group.length,
      taskCountMean: estimateMean(group.map((row) => row.taskCount)),
      metrics: metricEstimates,
    };
  });
}

function pairedComparisons(rows: readonly ExperimentRow[]): unknown[] {
  const keys = new Set(
    rows.map((row) => [row.kind, row.scenario, row.loadTarget, row.queuePolicy].join("|")),
  );
  const output: unknown[] = [];
  for (const key of keys) {
    const [kind, scenario, loadTarget, queuePolicy] = key.split("|");
    const group = rows.filter(
      (row) => [row.kind, row.scenario, row.loadTarget, row.queuePolicy].join("|") === key,
    );
    const utility = group
      .filter((row) => row.scheduler === "utility-balanced")
      .sort((a, b) => a.seed - b.seed);
    if (utility.length === 0) continue;
    const baselineNames = [...new Set(group.map((row) => row.scheduler))].filter(
      (name) => name !== "utility-balanced",
    );
    for (const baselineName of baselineNames) {
      const baseline = group
        .filter((row) => row.scheduler === baselineName)
        .sort((a, b) => a.seed - b.seed);
      if (
        baseline.length !== utility.length ||
        baseline.some((row, index) => row.seed !== utility[index]?.seed)
      )
        continue;
      for (const metric of [
        "responseTimeMs.p95",
        "taskAttributedCostUsd",
        "sloViolationRate",
      ] as const) {
        const value = (row: ExperimentRow): number =>
          metric === "responseTimeMs.p95" ? row.metrics.responseTimeMs.p95 : row.metrics[metric];
        output.push({
          kind,
          scenario,
          loadTarget: Number(loadTarget),
          queuePolicy,
          treatment: "utility-balanced",
          baseline: baselineName,
          metric,
          utilityMinusBaseline: pairedTTest(baseline.map(value), utility.map(value)),
        });
      }
    }
  }
  return output;
}

function paretoPoints(rows: readonly ExperimentRow[]): unknown[] {
  const sweep = rows.filter((row) => row.kind === "weight-sweep");
  const groups = new Map<string, ExperimentRow[]>();
  for (const row of sweep) {
    const key = `${row.scenario}|${row.queuePolicy}|${row.scheduler}`;
    const values = groups.get(key) ?? [];
    values.push(row);
    groups.set(key, values);
  }
  const points = [...groups].map(([key, values]) => {
    const [scenario, queuePolicy, weights] = key.split("|");
    return {
      scenario,
      queuePolicy,
      weights,
      seeds: values.length,
      taskAttributedCostUsd: estimateMean(values.map((row) => row.metrics.taskAttributedCostUsd)),
      p95ResponseTimeMs: estimateMean(values.map((row) => row.metrics.responseTimeMs.p95)),
    };
  });
  return points.map((point) => ({
    ...point,
    paretoOptimal: !points.some(
      (other) =>
        other !== point &&
        other.queuePolicy === point.queuePolicy &&
        other.taskAttributedCostUsd.mean <= point.taskAttributedCostUsd.mean &&
        other.p95ResponseTimeMs.mean <= point.p95ResponseTimeMs.mean &&
        (other.taskAttributedCostUsd.mean < point.taskAttributedCostUsd.mean ||
          other.p95ResponseTimeMs.mean < point.p95ResponseTimeMs.mean),
    ),
  }));
}

function csvEscape(value: unknown): string {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return `"${text.replaceAll('"', '""')}"`;
}

function rowsToCsv(rows: readonly ExperimentRow[]): string {
  const headers = [
    "kind",
    "scenario",
    "loadTarget",
    "queuePolicy",
    "seed",
    "scheduler",
    "taskCount",
    ...METRIC_KEYS,
  ];
  const lines = [headers.join(",")];
  for (const row of rows) {
    lines.push(
      headers
        .map((header) =>
          csvEscape(
            header in row
              ? (row as unknown as Record<string, unknown>)[header]
              : metricValue(row.metrics, header as MetricKey),
          ),
        )
        .join(","),
    );
  }
  return `${lines.join("\n")}\n`;
}

function aggregatesToCsv(rows: readonly unknown[]): string {
  const headers = [
    "kind",
    "scenario",
    "loadTarget",
    "queuePolicy",
    "scheduler",
    "seeds",
    "taskCountMean",
    ...METRIC_KEYS.flatMap((key) => [`${key}Mean`, `${key}Lower95`, `${key}Upper95`]),
  ];
  const lines = [headers.join(",")];
  for (const unknownRow of rows) {
    const row = unknownRow as {
      kind: string;
      scenario: string;
      loadTarget: number;
      queuePolicy: string;
      scheduler: string;
      seeds: number;
      taskCountMean: { mean: number };
      metrics: Record<MetricKey, { mean: number; lower95: number; upper95: number }>;
    };
    const flat: Record<string, unknown> = {
      kind: row.kind,
      scenario: row.scenario,
      loadTarget: row.loadTarget,
      queuePolicy: row.queuePolicy,
      scheduler: row.scheduler,
      seeds: row.seeds,
      taskCountMean: row.taskCountMean.mean,
    };
    for (const key of METRIC_KEYS) {
      flat[`${key}Mean`] = row.metrics[key].mean;
      flat[`${key}Lower95`] = row.metrics[key].lower95;
      flat[`${key}Upper95`] = row.metrics[key].upper95;
    }
    lines.push(headers.map((header) => csvEscape(flat[header])).join(","));
  }
  return `${lines.join("\n")}\n`;
}

export async function runExperimentSuite(
  settings: ExperimentSettings = {},
): Promise<HarnessOutput> {
  const startedAtMs = Date.now();
  const seeds = settings.seeds ?? Array.from({ length: 30 }, (_, index) => 10_000 + index);
  const loads = settings.loadTargets ?? [0.5, 0.8, 0.95];
  const policies = settings.queuePolicies ?? ["fifo", "backfill"];
  const minimumTasks = settings.minimumTasks ?? 2_500;
  const initialHorizonMs = settings.horizonMs ?? 120_000;
  const warmupFraction = settings.warmupFraction ?? 0.1;
  const rows: ExperimentRow[] = [];

  for (const loadTarget of loads) {
    for (const seed of seeds) {
      const generated = calibratedWorkload(
        loadTarget,
        seed,
        BASE_FLEET,
        true,
        minimumTasks,
        initialHorizonMs,
      );
      for (const queuePolicy of policies) {
        for (const definition of BASE_SCHEDULERS) {
          const row = runOne(
            definition.name,
            definition.create(schedulerSeed(seed, definition.name)),
            seed,
            loadTarget,
            queuePolicy,
            generated.tasks,
            generated.config,
            generated.horizonMs,
            BASE_FLEET,
            warmupFraction,
          );
          rows.push(row);
        }
        if (!settings.quiet) {
          console.log(
            `baseline load=${loadTarget} queue=${queuePolicy} seed=${seed}: ${generated.tasks.length} identical tasks x ${BASE_SCHEDULERS.length} schedulers`,
          );
        }
      }

      if (loadTarget === 0.8) {
        for (const queuePolicy of policies) {
          for (const sweep of SWEEP_WEIGHTS) {
            const result = runOne(
              `weights-${sweep.name}`,
              new UtilityScheduler({ weights: sweep.weights }),
              seed,
              loadTarget,
              queuePolicy,
              generated.tasks,
              generated.config,
              generated.horizonMs,
              BASE_FLEET,
              warmupFraction,
            );
            result.kind = "weight-sweep";
            rows.push(result);
          }
          const balanced: UtilityWeights = {
            latency: 0.25,
            cost: 0.25,
            fragmentation: 0.25,
            sloRisk: 0.25,
          };
          const ablations: {
            name: string;
            weights?: UtilityWeights;
            normalization?: "minmax" | "fixed";
          }[] = [
            ...(["latency", "cost", "fragmentation", "sloRisk"] as const).map((term) => ({
              name: `without-${term}`,
              weights: { ...balanced, [term]: 0 },
            })),
            { name: "fixed-reference-normalization", weights: balanced, normalization: "fixed" },
          ];
          for (const ablation of ablations) {
            const result = runOne(
              ablation.name,
              new UtilityScheduler({
                ...(ablation.weights ? { weights: ablation.weights } : {}),
                ...(ablation.normalization ? { normalization: ablation.normalization } : {}),
              }),
              seed,
              loadTarget,
              queuePolicy,
              generated.tasks,
              generated.config,
              generated.horizonMs,
              BASE_FLEET,
              warmupFraction,
            );
            result.kind = "ablation";
            rows.push(result);
          }
        }
      }

      if (settings.includeSensitivity && loadTarget === 0.8) {
        for (const variant of [
          { scenario: "non-bursty", fleetName: "base" as const, bursty: false },
          { scenario: "compute-heavy", fleetName: "compute-heavy" as const, bursty: true },
          { scenario: "memory-heavy", fleetName: "memory-heavy" as const, bursty: true },
        ]) {
          const fleet = mixFleet(variant.fleetName);
          const generatedVariant = calibratedWorkload(
            loadTarget,
            seed,
            fleet,
            variant.bursty,
            minimumTasks,
            initialHorizonMs,
          );
          for (const queuePolicy of policies) {
            for (const definition of [
              BASE_SCHEDULERS[0],
              BASE_SCHEDULERS[2],
              BASE_SCHEDULERS[4],
              BASE_SCHEDULERS[6],
              BASE_SCHEDULERS[9],
            ]) {
              if (!definition) continue;
              const result = runOne(
                definition.name,
                definition.create(schedulerSeed(seed, definition.name)),
                seed,
                loadTarget,
                queuePolicy,
                generatedVariant.tasks,
                generatedVariant.config,
                generatedVariant.horizonMs,
                fleet,
                warmupFraction,
              );
              result.kind = "sensitivity";
              result.scenario = variant.scenario;
              rows.push(result);
            }
          }
        }
      }
    }
  }

  const output: HarnessOutput = {
    raw: rows,
    aggregated: aggregate(rows),
    pairedComparisons: pairedComparisons(rows.filter((row) => row.kind === "baseline")),
    pareto: paretoPoints(rows),
  };
  const resultDirectory = resolve(settings.outputDirectory ?? "results");
  await mkdir(resultDirectory, { recursive: true });
  await writeFile(resolve(resultDirectory, "raw.json"), `${JSON.stringify(output.raw, null, 2)}\n`);
  await writeFile(
    resolve(resultDirectory, "aggregated.json"),
    `${JSON.stringify(output.aggregated, null, 2)}\n`,
  );
  await writeFile(
    resolve(resultDirectory, "paired-comparisons.json"),
    `${JSON.stringify(output.pairedComparisons, null, 2)}\n`,
  );
  await writeFile(
    resolve(resultDirectory, "pareto.json"),
    `${JSON.stringify(output.pareto, null, 2)}\n`,
  );
  await writeFile(resolve(resultDirectory, "raw.csv"), rowsToCsv(output.raw));
  await writeFile(resolve(resultDirectory, "aggregated.csv"), aggregatesToCsv(output.aggregated));

  if (!settings.quiet) {
    const baselineSummary = output.aggregated
      .filter((row) => (row as { kind: string }).kind === "baseline")
      .map((unknownRow) => {
        const row = unknownRow as {
          loadTarget: number;
          queuePolicy: string;
          scheduler: string;
          seeds: number;
          metrics: Record<string, { mean: number; lower95: number; upper95: number }>;
        };
        const p95 = row.metrics.responseP95Ms;
        return {
          load: row.loadTarget,
          queue: row.queuePolicy,
          scheduler: row.scheduler,
          seeds: row.seeds,
          p95MeanMs: p95?.mean,
          p95Lower95Ms: p95?.lower95,
          p95Upper95Ms: p95?.upper95,
          taskCostUsd: row.metrics.taskAttributedCostUsd?.mean,
          provisionedCostUsd: row.metrics.provisionedCostUsd?.mean,
          sloViolationRate: row.metrics.sloViolationRate?.mean,
          cpuUtilization: row.metrics.cpuUtilizationMean?.mean,
        };
      });
    console.log("Baseline summary: means and 95% confidence intervals across seeds.");
    console.table(baselineSummary);
    console.log(
      `Experiment suite elapsed: ${((Date.now() - startedAtMs) / 1000).toFixed(1)} seconds.`,
    );
  }
  return output;
}

export function runDeterminismSample(): readonly SimulationResult[] {
  const seed = 1234;
  const generated = calibratedWorkload(0.5, seed, BASE_FLEET, false, 40, 10_000);
  const scheduler = new UtilityScheduler({ preset: "balanced" });
  const config: SimulationConfig = {
    fleet: BASE_FLEET,
    workload: generated.config,
    scheduler,
    seed,
    horizonMs: generated.horizonMs,
    queuePolicy: "fifo",
  };
  const source = new FixedWorkload(generated.tasks);
  return [run(config, source), run(config, source)];
}
