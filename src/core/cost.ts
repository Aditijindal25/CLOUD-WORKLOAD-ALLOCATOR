import type { Task, VmSnapshot, VmType } from "./types.js";

const MILLISECONDS_PER_HOUR = 3_600_000;

export function taskAttributedCostUsd(
  task: Pick<Task, "cpuCores" | "memoryMiB">,
  runtimeMs: number,
  vm:
    | Pick<VmType, "cpuCores" | "memoryMiB" | "hourlyPriceUsd">
    | Pick<VmSnapshot, "totalCpuCores" | "totalMemoryMiB" | "hourlyPriceUsd">,
): number {
  const cpuCapacity = "cpuCores" in vm ? vm.cpuCores : vm.totalCpuCores;
  const memoryCapacity = "memoryMiB" in vm ? vm.memoryMiB : vm.totalMemoryMiB;
  const resourceShare = (task.cpuCores / cpuCapacity + task.memoryMiB / memoryCapacity) / 2;
  return (runtimeMs * vm.hourlyPriceUsd * resourceShare) / MILLISECONDS_PER_HOUR;
}

export function provisionedCostUsd(provisionedMs: number, hourlyPriceUsd: number): number {
  return (provisionedMs * hourlyPriceUsd) / MILLISECONDS_PER_HOUR;
}
