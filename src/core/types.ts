export type PriorityClass = "low" | "normal" | "high";

export interface Task {
  id: string;
  arrivalTimeMs: number;
  cpuCores: number;
  memoryMiB: number;
  durationMs: number;
  priority: PriorityClass;
  /** SLO budget measured from arrival, not an absolute simulation timestamp. */
  deadlineMs: number;
}

export interface VmType {
  id: string;
  cpuCores: number;
  memoryMiB: number;
  speedFactor: number;
  hourlyPriceUsd: number;
  startupDelayMs: number;
}

export type VmStatus = "provisioning" | "ready" | "stopping" | "stopped";

export interface VmInstance {
  id: string;
  type: VmType;
  status: VmStatus;
}

interface EventBase {
  timeMs: number;
}

export type EventDraft =
  | (EventBase & { type: "arrival"; task: Task })
  | (EventBase & { type: "start"; taskId: string; vmId: string })
  | (EventBase & { type: "completion"; taskId: string; vmId: string })
  | (EventBase & { type: "scale-up"; vmId: string })
  | (EventBase & { type: "scale-down"; vmId: string });

export type SimEvent = EventDraft & { sequence: number };

export interface EventQueue {
  push(event: SimEvent): void;
  peek(): SimEvent | undefined;
  pop(): SimEvent | undefined;
  readonly size: number;
}

export interface VmSnapshot {
  id: string;
  status: "ready";
  totalCpuCores: number;
  freeCpuCores: number;
  totalMemoryMiB: number;
  freeMemoryMiB: number;
  speedFactor: number;
  hourlyPriceUsd: number;
  runningTasks: number;
  queuedWorkMs: number;
  estimatedStartDelayMs: number;
}

export interface Scheduler {
  chooseVm(task: Task, candidates: readonly VmSnapshot[], nowMs: number): string | null;
}

export interface WorkloadConfig {
  arrivalRatePerSecond: number;
  bursty: boolean;
  meanDurationMs: number;
  durationLogNormalSigma: number;
  maxCpuCores: number;
  maxMemoryMiB: number;
}

export interface SimulationConfig {
  fleet: readonly VmType[];
  workload: WorkloadConfig;
  scheduler: Scheduler;
  seed: number;
  horizonMs: number;
  queuePolicy?: "fifo" | "backfill";
}

export interface TaskCompletion {
  taskId: string;
  vmId: string;
  arrivalTimeMs: number;
  deadlineMs: number;
  priority: PriorityClass;
  startedAtMs: number;
  completedAtMs: number;
  attributedCostUsd: number;
  cpuCores: number;
  memoryMiB: number;
  vmCpuCapacityCores: number;
  vmMemoryCapacityMiB: number;
  placementFragmentation: number;
}

export interface VmUsage {
  vmId: string;
  cpuCapacityCores: number;
  memoryCapacityMiB: number;
  provisionedMs: number;
  provisionedCostUsd: number;
  taskAttributedCostUsd: number;
  busyCpuMs: number;
  busyMemMiBMs: number;
  maxCpuCoresUsed: number;
  maxMemoryMiBUsed: number;
}

export interface SimulationResult {
  completedTasks: readonly TaskCompletion[];
  unschedulableTaskIds: readonly string[];
  eventsProcessed: number;
  eventTrace: readonly SimEvent[];
  finishedAtMs: number;
  vmUsage: readonly VmUsage[];
}

export interface WorkloadSource {
  tasks(untilMs: number): Iterable<Task>;
}
