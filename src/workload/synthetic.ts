import type { Task, WorkloadConfig, WorkloadSource } from "../core/types.js";
import { deriveSeed, logNormalDuration, mulberry32 } from "./random.js";

function positiveInteger(value: number, name: string): number {
  if (!Number.isFinite(value) || value < 1) {
    throw new RangeError(`${name} must be a finite number of at least 1`);
  }
  return Math.ceil(value);
}

export class SyntheticWorkload implements WorkloadSource {
  private readonly arrivals: () => number;
  private readonly durations: () => number;
  private readonly resources: () => number;

  constructor(
    private readonly config: WorkloadConfig,
    seed: number,
  ) {
    if (config.arrivalRatePerSecond < 0 || !Number.isFinite(config.arrivalRatePerSecond)) {
      throw new RangeError("arrivalRatePerSecond must be finite and non-negative");
    }
    if (
      !(config.meanDurationMs > 0) ||
      !Number.isFinite(config.meanDurationMs) ||
      !(config.durationLogNormalSigma >= 0) ||
      !Number.isFinite(config.durationLogNormalSigma)
    ) {
      throw new RangeError("duration parameters must be positive and finite");
    }
    if (!Number.isSafeInteger(config.maxCpuCores) || config.maxCpuCores < 1) {
      throw new RangeError("maxCpuCores must be a positive integer");
    }
    if (
      !Number.isSafeInteger(config.maxMemoryMiB) ||
      config.maxMemoryMiB < 128 ||
      config.maxMemoryMiB % 128 !== 0
    ) {
      throw new RangeError("maxMemoryMiB must be a positive multiple of 128");
    }
    this.arrivals = mulberry32(deriveSeed(seed, 0));
    this.durations = mulberry32(deriveSeed(seed, 1));
    this.resources = mulberry32(deriveSeed(seed, 2));
  }

  *tasks(untilMs: number): Iterable<Task> {
    if (!Number.isSafeInteger(untilMs) || untilMs < 0) {
      throw new RangeError("untilMs must be a non-negative safe integer");
    }
    const ratePerMs = this.config.arrivalRatePerSecond / 1000;
    let arrivalTimeMs = 0;
    let taskNumber = 0;

    while (ratePerMs > 0) {
      const secondsOfDay = (arrivalTimeMs % 86_400_000) / 1000;
      const dailyFactor = this.config.bursty
        ? 0.55 + 0.45 * (1 + Math.sin((2 * Math.PI * (secondsOfDay - 28_800)) / 86_400))
        : 1;
      const spikeFactor =
        this.config.bursty && secondsOfDay >= 43_200 && secondsOfDay < 43_800 ? 3 : 1;
      const sample = Math.max(this.arrivals(), Number.EPSILON);
      const intervalMs = Math.max(
        1,
        Math.ceil(-Math.log(sample) / (ratePerMs * dailyFactor * spikeFactor)),
      );
      arrivalTimeMs += intervalMs;
      if (arrivalTimeMs > untilMs) return;

      const cpuCores =
        1 + Math.floor(this.resources() * positiveInteger(this.config.maxCpuCores, "maxCpuCores"));
      const memoryMiB =
        128 *
        (1 +
          Math.floor(
            this.resources() *
              positiveInteger(this.config.maxMemoryMiB / 128, "maxMemoryMiB / 128"),
          ));
      const prioritySample = this.resources();
      const priority = prioritySample < 0.1 ? "high" : prioritySample < 0.4 ? "low" : "normal";
      const durationMs = logNormalDuration(
        this.durations,
        this.config.meanDurationMs,
        this.config.durationLogNormalSigma,
      );
      yield {
        id: `task-${taskNumber++}`,
        arrivalTimeMs,
        cpuCores,
        memoryMiB,
        durationMs,
        priority,
        deadlineMs: Math.max(1, Math.ceil(durationMs * 1.5)),
      };
    }
  }
}
