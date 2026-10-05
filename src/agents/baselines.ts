import type { Scheduler, Task, VmSnapshot } from "../core/types.js";
import { mulberry32 } from "../workload/random.js";

function byId(candidates: readonly VmSnapshot[]): VmSnapshot[] {
  return [...candidates].sort((left, right) => left.id.localeCompare(right.id));
}

function currentLoad(vm: VmSnapshot): number {
  return (1 - vm.freeCpuCores / vm.totalCpuCores + 1 - vm.freeMemoryMiB / vm.totalMemoryMiB) / 2;
}

function postPlacement(vm: VmSnapshot, task: Task): { cpu: number; memory: number } {
  return {
    cpu: (vm.totalCpuCores - vm.freeCpuCores + task.cpuCores) / vm.totalCpuCores,
    memory: (vm.totalMemoryMiB - vm.freeMemoryMiB + task.memoryMiB) / vm.totalMemoryMiB,
  };
}

export class SeededRandomScheduler implements Scheduler {
  private readonly random: () => number;

  constructor(seed: number) {
    this.random = mulberry32(seed);
  }

  chooseVm(_task: Task, candidates: readonly VmSnapshot[]): string | null {
    const ordered = byId(candidates);
    if (ordered.length === 0) return null;
    return ordered[Math.floor(this.random() * ordered.length)]?.id ?? null;
  }
}

export class RoundRobinScheduler implements Scheduler {
  private nextAfterId: string | undefined;

  chooseVm(_task: Task, candidates: readonly VmSnapshot[]): string | null {
    const ordered = byId(candidates);
    if (ordered.length === 0) return null;
    const next =
      ordered.find((vm) => this.nextAfterId === undefined || vm.id > this.nextAfterId) ??
      ordered[0];
    if (!next) return null;
    this.nextAfterId = next.id;
    return next.id;
  }
}

export class LeastLoadedScheduler implements Scheduler {
  chooseVm(_task: Task, candidates: readonly VmSnapshot[]): string | null {
    return (
      [...candidates].sort(
        (left, right) => currentLoad(left) - currentLoad(right) || left.id.localeCompare(right.id),
      )[0]?.id ?? null
    );
  }
}

export class BestFitScheduler implements Scheduler {
  chooseVm(task: Task, candidates: readonly VmSnapshot[]): string | null {
    return (
      [...candidates].sort((left, right) => {
        const leftFit =
          (left.freeCpuCores - task.cpuCores) / left.totalCpuCores +
          (left.freeMemoryMiB - task.memoryMiB) / left.totalMemoryMiB;
        const rightFit =
          (right.freeCpuCores - task.cpuCores) / right.totalCpuCores +
          (right.freeMemoryMiB - task.memoryMiB) / right.totalMemoryMiB;
        return leftFit - rightFit || left.id.localeCompare(right.id);
      })[0]?.id ?? null
    );
  }
}

export class PowerOfTwoChoicesScheduler implements Scheduler {
  private readonly random: () => number;

  constructor(seed: number) {
    this.random = mulberry32(seed);
  }

  chooseVm(_task: Task, candidates: readonly VmSnapshot[]): string | null {
    const ordered = byId(candidates);
    if (ordered.length <= 2) return new LeastLoadedScheduler().chooseVm(_task, ordered);
    const firstIndex = Math.floor(this.random() * ordered.length);
    let secondIndex = Math.floor(this.random() * (ordered.length - 1));
    if (secondIndex >= firstIndex) secondIndex += 1;
    const first = ordered[firstIndex];
    const second = ordered[secondIndex];
    if (!first || !second) return null;
    return currentLoad(first) < currentLoad(second) ||
      (currentLoad(first) === currentLoad(second) && first.id < second.id)
      ? first.id
      : second.id;
  }
}

export class KubernetesFilterScoreScheduler implements Scheduler {
  chooseVm(task: Task, candidates: readonly VmSnapshot[]): string | null {
    return (
      [...candidates].sort((left, right) => {
        const leftUse = postPlacement(left, task);
        const rightUse = postPlacement(right, task);
        const leftScore =
          1 - (leftUse.cpu + leftUse.memory) / 2 + 1 - Math.abs(leftUse.cpu - leftUse.memory);
        const rightScore =
          1 - (rightUse.cpu + rightUse.memory) / 2 + 1 - Math.abs(rightUse.cpu - rightUse.memory);
        return rightScore - leftScore || left.id.localeCompare(right.id);
      })[0]?.id ?? null
    );
  }
}
