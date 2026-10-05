/// <reference lib="webworker" />
import { run } from "../../../src/core/simulator";
import type { VmType, WorkloadConfig, WorkloadSource } from "../../../src/core/types";
import { calculateMetrics } from "../../../src/metrics/index";
import { SyntheticWorkload } from "../../../src/workload/synthetic";
import { createScheduler } from "../lib/scheduler-catalog";
import { buildTimeline } from "../lib/timeline";
import type { SimulationRequest, WorkerMessage } from "../lib/types";

const workerScope = self as DedicatedWorkerGlobalScope;

const fleet: readonly VmType[] = [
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

const horizonMs = 60_000;
const meanDurationMs = 1_000;
const meanCpuCores = 4.5;

workerScope.onmessage = (event: MessageEvent<SimulationRequest>) => {
  const request = event.data;
  const send = (message: WorkerMessage): void => workerScope.postMessage(message);
  try {
    send({ type: "progress", requestId: request.requestId, message: "Generating seeded workload" });
    const effectiveCapacity = fleet.reduce((sum, vm) => sum + vm.cpuCores * vm.speedFactor, 0);
    const workload: WorkloadConfig = {
      arrivalRatePerSecond:
        (request.loadTarget * effectiveCapacity * 1000) / (meanCpuCores * meanDurationMs),
      bursty: true,
      meanDurationMs,
      durationLogNormalSigma: 0.7,
      maxCpuCores: 8,
      maxMemoryMiB: 8_192,
    };
    const tasks = [...new SyntheticWorkload(workload, request.seed).tasks(horizonMs)];
    const source: WorkloadSource = { tasks: () => tasks };
    send({
      type: "progress",
      requestId: request.requestId,
      message: `Simulating ${tasks.length.toLocaleString()} tasks`,
    });
    const result = run(
      {
        fleet,
        workload,
        scheduler: createScheduler(request.scheduler, request.seed, request.weights),
        seed: request.seed,
        horizonMs,
        queuePolicy: request.queuePolicy,
      },
      source,
    );
    const metrics = calculateMetrics(result);
    send({
      type: "result",
      response: {
        requestId: request.requestId,
        result,
        metrics,
        tasks,
        fleet,
        timeline: buildTimeline(result, tasks, fleet),
      },
    });
  } catch (error) {
    send({
      type: "error",
      requestId: request.requestId,
      message: error instanceof Error ? error.message : "Simulation failed unexpectedly.",
    });
  }
};
