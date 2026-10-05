import { mkdir, writeFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { resolve } from "node:path";
import { BestFitScheduler, PowerOfTwoChoicesScheduler } from "../agents/baselines.js";
import { FirstFitScheduler } from "../agents/first-fit.js";
import { UtilityScheduler } from "../agents/utility.js";
import type { Scheduler, Task, VmSnapshot } from "../core/types.js";

interface BenchmarkResult {
  scheduler: string;
  vmCount: number;
  sampleCount: number;
  medianElapsedMs: number;
  medianDecisionsPerSecond: number;
  decisionChecksum: number;
  samples: { elapsedMs: number; decisions: number; decisionsPerSecond: number }[];
}

const VM_COUNTS = [10, 100, 1_000] as const;
const WARMUP_DECISIONS = 10_000;
const TARGET_SAMPLE_DURATION_MS = 500;
const SAMPLE_COUNT = 5;

const task: Task = {
  id: "benchmark-task",
  arrivalTimeMs: 1_000,
  cpuCores: 2,
  memoryMiB: 1_024,
  durationMs: 1_000,
  priority: "normal",
  deadlineMs: 5_000,
};

function makeCandidates(count: number): VmSnapshot[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `vm-${String(index).padStart(4, "0")}`,
    status: "ready" as const,
    totalCpuCores: 16,
    freeCpuCores: 8 + (index % 8),
    totalMemoryMiB: 32_768,
    freeMemoryMiB: 16_384 + (index % 16) * 1_024,
    speedFactor: 0.8 + (index % 9) * 0.15,
    hourlyPriceUsd: 0.08 + (index % 8) * 0.07,
    runningTasks: index % 6,
    queuedWorkMs: (index % 6) * 500,
    estimatedStartDelayMs: (index % 6) * 100,
  }));
}

function schedulers(seed: number): { name: string; create: () => Scheduler }[] {
  return [
    { name: "first-fit", create: () => new FirstFitScheduler() },
    { name: "best-fit", create: () => new BestFitScheduler() },
    { name: "power-of-two-choices", create: () => new PowerOfTwoChoicesScheduler(seed) },
    { name: "utility-balanced", create: () => new UtilityScheduler({ preset: "balanced" }) },
  ];
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  const lower = sorted[middle - 1] ?? 0;
  const upper = sorted[middle] ?? lower;
  return sorted.length % 2 === 0 ? (lower + upper) / 2 : upper;
}

function runDecisions(
  scheduler: Scheduler,
  candidateVariants: readonly (readonly VmSnapshot[])[],
  decisions: number,
  startingDecision: number,
): number {
  let checksum = 2_166_136_261;
  for (let decision = 0; decision < decisions; decision += 1) {
    const absoluteDecision = startingDecision + decision;
    const candidates = candidateVariants[absoluteDecision % candidateVariants.length];
    if (!candidates) throw new Error("benchmark candidate variant is missing");
    const selectedVm = scheduler.chooseVm(task, candidates, task.arrivalTimeMs + absoluteDecision);
    if (selectedVm === null) {
      throw new Error("benchmark scheduler failed to select a feasible VM");
    }
    checksum = Math.imul(checksum ^ selectedVm.charCodeAt(selectedVm.length - 1), 16_777_619) >>> 0;
  }
  return checksum;
}

function measureTimedSample(
  scheduler: Scheduler,
  candidateVariants: readonly (readonly VmSnapshot[])[],
): { elapsedMs: number; decisions: number; decisionsPerSecond: number; decisionChecksum: number } {
  const batchSize = 32;
  const start = performance.now();
  let decisions = 0;
  let elapsedMs = 0;
  let decisionChecksum = 2_166_136_261;
  do {
    decisionChecksum =
      Math.imul(
        decisionChecksum ^ runDecisions(scheduler, candidateVariants, batchSize, decisions),
        16_777_619,
      ) >>> 0;
    decisions += batchSize;
    elapsedMs = performance.now() - start;
  } while (elapsedMs < TARGET_SAMPLE_DURATION_MS);
  return {
    elapsedMs,
    decisions,
    decisionsPerSecond: decisions / (elapsedMs / 1000),
    decisionChecksum,
  };
}

export async function runSchedulerBenchmark(): Promise<BenchmarkResult[]> {
  const results: BenchmarkResult[] = [];
  for (const vmCount of VM_COUNTS) {
    const candidates = makeCandidates(vmCount);
    const variantCount = Math.min(vmCount, 16);
    const candidateVariants = Array.from({ length: variantCount }, (_, offset) => [
      ...candidates.slice(offset),
      ...candidates.slice(0, offset),
    ]);
    for (const definition of schedulers(20539)) {
      const samples: {
        elapsedMs: number;
        decisions: number;
        decisionsPerSecond: number;
        decisionChecksum: number;
      }[] = [];
      for (let sample = 0; sample < SAMPLE_COUNT; sample += 1) {
        const scheduler = definition.create();
        const warmupChecksum = runDecisions(scheduler, candidateVariants, WARMUP_DECISIONS, 0);
        if (warmupChecksum === 0)
          throw new Error("benchmark warm-up checksum was unexpectedly zero");
        samples.push(measureTimedSample(scheduler, candidateVariants));
      }
      const elapsedSamples = samples.map((sample) => sample.elapsedMs);
      const rateSamples = samples.map((sample) => sample.decisionsPerSecond);
      results.push({
        scheduler: definition.name,
        vmCount,
        sampleCount: SAMPLE_COUNT,
        medianElapsedMs: median(elapsedSamples),
        medianDecisionsPerSecond: median(rateSamples),
        decisionChecksum:
          samples.reduce((checksum, sample) => checksum ^ sample.decisionChecksum, 0) >>> 0,
        samples,
      });
    }
  }

  const report = {
    methodology:
      "Median of three minimum-duration timed samples after 1000 warm-up decisions per sample; fixed synthetic feasible VM snapshots.",
    nodeVersion: process.version,
    platform: process.platform,
    architecture: process.arch,
    warmupDecisionsPerSample: WARMUP_DECISIONS,
    targetSampleDurationMs: TARGET_SAMPLE_DURATION_MS,
    sampleCount: SAMPLE_COUNT,
    results,
  };
  const outputDirectory = resolve("results");
  await mkdir(outputDirectory, { recursive: true });
  await writeFile(
    resolve(outputDirectory, "benchmark.json"),
    `${JSON.stringify(report, null, 2)}\n`,
  );
  console.table(
    results.map(({ scheduler, vmCount, medianElapsedMs, medianDecisionsPerSecond }) => ({
      scheduler,
      vmCount,
      medianMs: medianElapsedMs.toFixed(2),
      decisionsPerSecond: Math.round(medianDecisionsPerSecond).toLocaleString(),
    })),
  );
  console.log("Wrote measured scheduler benchmark to results/benchmark.json");
  return results;
}

await runSchedulerBenchmark();
