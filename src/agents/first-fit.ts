import type { Scheduler, Task, VmSnapshot } from "../core/types.js";

export class FirstFitScheduler implements Scheduler {
  chooseVm(task: Task, candidates: readonly VmSnapshot[], _nowMs: number): string | null {
    return (
      candidates.find(
        (vm) => vm.freeCpuCores >= task.cpuCores && vm.freeMemoryMiB >= task.memoryMiB,
      )?.id ?? null
    );
  }
}
