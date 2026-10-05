import { MinHeapEventQueue } from "./event-queue.js";
import type {
  EventDraft,
  SimEvent,
  SimulationConfig,
  SimulationResult,
  Task,
  TaskCompletion,
  VmInstance,
  VmSnapshot,
  VmUsage,
  WorkloadSource,
} from "./types.js";
import { SyntheticWorkload } from "../workload/synthetic.js";
import { provisionedCostUsd, taskAttributedCostUsd } from "./cost.js";

interface Allocation {
  task: Task;
  vmId: string;
  status: "reserved" | "running";
  placementFragmentation: number;
  startedAtMs?: number;
}

interface VmState {
  instance: VmInstance;
  allocatedCpuCores: number;
  allocatedMemoryMiB: number;
  runningTaskIds: Set<string>;
  busyCpuMs: number;
  busyMemMiBMs: number;
  taskAttributedCostUsd: number;
  maxCpuCoresUsed: number;
  maxMemoryMiBUsed: number;
  allocations: Map<string, Allocation>;
}

function validateConfig(config: SimulationConfig): void {
  if (!Number.isSafeInteger(config.seed)) throw new RangeError("seed must be a safe integer");
  if (!Number.isSafeInteger(config.horizonMs) || config.horizonMs < 0) {
    throw new RangeError("horizonMs must be a non-negative safe integer");
  }
  if (config.fleet.length === 0) throw new RangeError("fleet must contain at least one VM");
  for (const vm of config.fleet) {
    if (!Number.isSafeInteger(vm.cpuCores) || vm.cpuCores < 1) {
      throw new RangeError(`VM ${vm.id} cpuCores must be a positive integer`);
    }
    if (!Number.isSafeInteger(vm.memoryMiB) || vm.memoryMiB < 1) {
      throw new RangeError(`VM ${vm.id} memoryMiB must be a positive integer`);
    }
    if (!(vm.speedFactor > 0) || !Number.isFinite(vm.speedFactor)) {
      throw new RangeError(`VM ${vm.id} speedFactor must be positive and finite`);
    }
    if (!Number.isSafeInteger(vm.startupDelayMs) || vm.startupDelayMs < 0) {
      throw new RangeError(`VM ${vm.id} startupDelayMs must be a non-negative integer`);
    }
    if (!(vm.hourlyPriceUsd >= 0) || !Number.isFinite(vm.hourlyPriceUsd)) {
      throw new RangeError(`VM ${vm.id} hourlyPriceUsd must be non-negative and finite`);
    }
  }
}

export function run(
  config: SimulationConfig,
  workloadSource: WorkloadSource = new SyntheticWorkload(config.workload, config.seed),
): SimulationResult {
  validateConfig(config);
  const workload = new SyntheticWorkload(config.workload, config.seed);
  const eventQueue = new MinHeapEventQueue();
  const trace: SimEvent[] = [];
  const completedTasks: TaskCompletion[] = [];
  const unschedulableTaskIds: string[] = [];
  const pendingTasks: Task[] = [];
  const allocations = new Map<string, Allocation>();
  const vmStates: VmState[] = config.fleet.map((type, index) => ({
    instance: { id: `vm-${index}-${type.id}`, type, status: "ready" },
    allocatedCpuCores: 0,
    allocatedMemoryMiB: 0,
    runningTaskIds: new Set(),
    busyCpuMs: 0,
    busyMemMiBMs: 0,
    taskAttributedCostUsd: 0,
    maxCpuCoresUsed: 0,
    maxMemoryMiBUsed: 0,
    allocations: new Map(),
  }));
  let nextSequence = 0;

  const schedule = (draft: EventDraft): void => {
    eventQueue.push({ ...draft, sequence: nextSequence++ } as SimEvent);
  };
  const snapshot = (state: VmState, nowMs: number): VmSnapshot => {
    const assigned = [...state.allocations.values()];
    const queuedWorkMs = assigned.reduce(
      (total, allocation) =>
        total + Math.ceil(allocation.task.durationMs / state.instance.type.speedFactor),
      0,
    );
    const runningEndTimes = assigned
      .filter(
        (allocation) => allocation.status === "running" && allocation.startedAtMs !== undefined,
      )
      .map(
        (allocation) =>
          allocation.startedAtMs! +
          Math.ceil(allocation.task.durationMs / state.instance.type.speedFactor),
      );
    const estimatedStartDelayMs =
      runningEndTimes.length === 0 ? 0 : Math.max(0, Math.min(...runningEndTimes) - nowMs);
    return {
      id: state.instance.id,
      status: "ready",
      totalCpuCores: state.instance.type.cpuCores,
      freeCpuCores: state.instance.type.cpuCores - state.allocatedCpuCores,
      totalMemoryMiB: state.instance.type.memoryMiB,
      freeMemoryMiB: state.instance.type.memoryMiB - state.allocatedMemoryMiB,
      speedFactor: state.instance.type.speedFactor,
      hourlyPriceUsd: state.instance.type.hourlyPriceUsd,
      runningTasks: state.runningTaskIds.size,
      queuedWorkMs,
      estimatedStartDelayMs,
    };
  };
  const candidatesFor = (task: Task, nowMs: number): VmSnapshot[] =>
    vmStates
      .filter((state) => state.instance.status === "ready")
      .map((state) => snapshot(state, nowMs))
      .filter((vm) => vm.freeCpuCores >= task.cpuCores && vm.freeMemoryMiB >= task.memoryMiB);
  const dispatch = (task: Task, nowMs: number): boolean => {
    const candidates = candidatesFor(task, nowMs);
    const vmId = config.scheduler.chooseVm(task, candidates, nowMs);
    const state = vmStates.find((candidate) => candidate.instance.id === vmId);
    if (!vmId || !state || !candidates.some((candidate) => candidate.id === vmId)) return false;

    state.allocatedCpuCores += task.cpuCores;
    state.allocatedMemoryMiB += task.memoryMiB;
    state.maxCpuCoresUsed = Math.max(state.maxCpuCoresUsed, state.allocatedCpuCores);
    state.maxMemoryMiBUsed = Math.max(state.maxMemoryMiBUsed, state.allocatedMemoryMiB);
    const allocation: Allocation = {
      task,
      vmId,
      status: "reserved",
      placementFragmentation: Math.abs(
        (state.instance.type.cpuCores - state.allocatedCpuCores) / state.instance.type.cpuCores -
          (state.instance.type.memoryMiB - state.allocatedMemoryMiB) /
            state.instance.type.memoryMiB,
      ),
    };
    allocations.set(task.id, allocation);
    state.allocations.set(task.id, allocation);
    schedule({ timeMs: nowMs, type: "start", taskId: task.id, vmId });
    return true;
  };
  const enqueueOrDispatch = (task: Task, nowMs: number): void => {
    if (task.cpuCores < 1 || task.memoryMiB < 1 || task.durationMs < 1) {
      unschedulableTaskIds.push(task.id);
      return;
    }
    const fitsFleet = vmStates.some(
      (state) =>
        state.instance.type.cpuCores >= task.cpuCores &&
        state.instance.type.memoryMiB >= task.memoryMiB,
    );
    if (!fitsFleet) {
      unschedulableTaskIds.push(task.id);
      return;
    }
    if (pendingTasks.length > 0) {
      if (config.queuePolicy === "backfill" && dispatch(task, nowMs)) return;
      pendingTasks.push(task);
      return;
    }
    if (dispatch(task, nowMs)) return;
    pendingTasks.push(task);
  };
  const retryPending = (nowMs: number): void => {
    if (config.queuePolicy === "backfill") {
      const stillPending: Task[] = [];
      for (const task of pendingTasks) {
        if (!dispatch(task, nowMs)) stillPending.push(task);
      }
      pendingTasks.splice(0, pendingTasks.length, ...stillPending);
      return;
    }
    while (pendingTasks.length > 0) {
      const task = pendingTasks[0];
      if (!task || !dispatch(task, nowMs)) return;
      pendingTasks.shift();
    }
  };

  for (const task of workloadSource.tasks(config.horizonMs)) {
    schedule({ timeMs: task.arrivalTimeMs, type: "arrival", task });
  }

  while (eventQueue.size > 0) {
    const event = eventQueue.pop();
    if (!event) break;
    trace.push(event);
    if (event.type === "arrival") {
      enqueueOrDispatch(event.task, event.timeMs);
    } else if (event.type === "start") {
      const allocation = allocations.get(event.taskId);
      if (!allocation) continue;
      allocation.status = "running";
      allocation.startedAtMs = event.timeMs;
      const state = vmStates.find((candidate) => candidate.instance.id === event.vmId);
      state?.runningTaskIds.add(event.taskId);
      const durationMs = Math.ceil(
        allocation.task.durationMs / (state?.instance.type.speedFactor ?? 1),
      );
      schedule({
        timeMs: event.timeMs + durationMs,
        type: "completion",
        taskId: event.taskId,
        vmId: event.vmId,
      });
    } else if (event.type === "completion") {
      const allocation = allocations.get(event.taskId);
      const state = vmStates.find((candidate) => candidate.instance.id === event.vmId);
      if (!allocation || !state || allocation.startedAtMs === undefined) continue;
      const elapsedMs = event.timeMs - allocation.startedAtMs;
      state.allocatedCpuCores -= allocation.task.cpuCores;
      state.allocatedMemoryMiB -= allocation.task.memoryMiB;
      state.runningTaskIds.delete(event.taskId);
      state.busyCpuMs += allocation.task.cpuCores * elapsedMs;
      state.busyMemMiBMs += allocation.task.memoryMiB * elapsedMs;
      const attributedCost = taskAttributedCostUsd(allocation.task, elapsedMs, state.instance.type);
      state.taskAttributedCostUsd += attributedCost;
      completedTasks.push({
        taskId: event.taskId,
        vmId: event.vmId,
        arrivalTimeMs: allocation.task.arrivalTimeMs,
        deadlineMs: allocation.task.deadlineMs,
        priority: allocation.task.priority,
        startedAtMs: allocation.startedAtMs,
        completedAtMs: event.timeMs,
        attributedCostUsd: attributedCost,
        cpuCores: allocation.task.cpuCores,
        memoryMiB: allocation.task.memoryMiB,
        vmCpuCapacityCores: state.instance.type.cpuCores,
        vmMemoryCapacityMiB: state.instance.type.memoryMiB,
        placementFragmentation: allocation.placementFragmentation,
      });
      allocations.delete(event.taskId);
      state.allocations.delete(event.taskId);
      retryPending(event.timeMs);
    }
  }

  unschedulableTaskIds.push(...pendingTasks.map((task) => task.id));
  const finishedAtMs = Math.max(
    config.horizonMs,
    trace.reduce((latest, event) => Math.max(latest, event.timeMs), 0),
  );
  const vmUsage: VmUsage[] = vmStates.map((state) => ({
    vmId: state.instance.id,
    cpuCapacityCores: state.instance.type.cpuCores,
    memoryCapacityMiB: state.instance.type.memoryMiB,
    provisionedMs: finishedAtMs,
    provisionedCostUsd: provisionedCostUsd(finishedAtMs, state.instance.type.hourlyPriceUsd),
    taskAttributedCostUsd: state.taskAttributedCostUsd,
    busyCpuMs: state.busyCpuMs,
    busyMemMiBMs: state.busyMemMiBMs,
    maxCpuCoresUsed: state.maxCpuCoresUsed,
    maxMemoryMiBUsed: state.maxMemoryMiBUsed,
  }));
  return {
    completedTasks,
    unschedulableTaskIds,
    eventsProcessed: trace.length,
    eventTrace: trace,
    finishedAtMs,
    vmUsage,
  };
}
