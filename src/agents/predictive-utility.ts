import { UtilityScheduler, type UtilitySchedulerOptions } from "./utility.js";
import type { Scheduler, Task, VmSnapshot } from "../core/types.js";
import type { DurationPredictor } from "../predictors/duration-model.js";

export class PredictiveUtilityScheduler implements Scheduler {
  private readonly utility: UtilityScheduler;

  constructor(
    private readonly durationPredictor: DurationPredictor,
    options: UtilitySchedulerOptions = { preset: "balanced" },
  ) {
    this.utility = new UtilityScheduler(options);
  }

  chooseVm(task: Task, candidates: readonly VmSnapshot[], nowMs: number): string | null {
    const estimatedTask: Task = {
      ...task,
      durationMs: this.durationPredictor.predictDurationMs(task),
    };
    return this.utility.chooseVm(estimatedTask, candidates, nowMs);
  }
}