import type { Metrics } from "../../../src/metrics/index";
import type { SimulationResult, Task, VmType } from "../../../src/core/types";

export type SchedulerId =
  | "first-fit"
  | "random"
  | "round-robin"
  | "least-loaded"
  | "best-fit"
  | "power-of-two"
  | "kubernetes-filter-score"
  | "utility-latency-first"
  | "utility-cost-first"
  | "utility-balanced"
  | "utility-custom";

export interface UtilityWeightControls {
  latency: number;
  cost: number;
  fragmentation: number;
  sloRisk: number;
}

export interface SimulationRequest {
  requestId: number;
  seed: number;
  loadTarget: number;
  queuePolicy: "fifo" | "backfill";
  scheduler: SchedulerId;
  weights: UtilityWeightControls;
}

export interface TimelinePoint {
  timeMs: number;
  pendingTasks: number;
  vmLoads: Record<string, { cpuPercent: number; memoryPercent: number }>;
}

export interface SimulationResponse {
  requestId: number;
  result: SimulationResult;
  metrics: Metrics;
  tasks: readonly Task[];
  fleet: readonly VmType[];
  timeline: readonly TimelinePoint[];
}

export type WorkerMessage =
  | { type: "progress"; requestId: number; message: string }
  | { type: "result"; response: SimulationResponse }
  | { type: "error"; requestId: number; message: string };

export interface AggregatedMetricEstimate {
  mean: number;
  lower95: number;
  upper95: number;
}

export interface AggregatedRow {
  kind: string;
  scenario: string;
  loadTarget: number;
  queuePolicy: "fifo" | "backfill";
  scheduler: string;
  seeds: number;
  taskCountMean: AggregatedMetricEstimate;
  metrics: Record<string, AggregatedMetricEstimate>;
}

export interface PairedComparison {
  kind: string;
  scenario: string;
  loadTarget: number;
  queuePolicy: "fifo" | "backfill";
  treatment: string;
  baseline: string;
  metric: string;
  utilityMinusBaseline: AggregatedMetricEstimate & {
    effectSizeCohensDz: number;
    tStatistic: number;
    pValueApprox: number;
    samples: number;
  };
}

export interface ParetoPoint {
  scenario: string;
  queuePolicy: "fifo" | "backfill";
  weights: string;
  seeds: number;
  taskAttributedCostUsd: AggregatedMetricEstimate;
  p95ResponseTimeMs: AggregatedMetricEstimate;
  paretoOptimal: boolean;
}

export interface ExperimentData {
  aggregated: AggregatedRow[];
  paired: PairedComparison[];
  pareto: ParetoPoint[];
}

export interface PlaybackState {
  timeline: readonly TimelinePoint[];
  currentIndex: number;
  isPlaying: boolean;
  speed: number;
}
