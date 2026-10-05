import type { SimulationResult, Task, VmType } from "../../../src/core/types";
import type { TimelinePoint } from "./types";

export function buildTimeline(
  result: SimulationResult,
  tasks: readonly Task[],
  fleet: readonly VmType[],
  maximumPoints = 180,
): TimelinePoint[] {
  if (maximumPoints < 2) throw new RangeError("maximumPoints must be at least 2");
  if (result.eventTrace.length === 0) return [];

  const taskById = new Map(tasks.map((task) => [task.id, task]));
  const starts = new Map<string, number>();
  for (const event of result.eventTrace) {
    if (event.type === "start") starts.set(event.taskId, event.timeMs);
  }
  const arrivalEvents = result.eventTrace.filter((event) => event.type === "arrival");
  const times = [...new Set(result.eventTrace.map((event) => event.timeMs))].sort((a, b) => a - b);
  const sampleCount = Math.min(times.length, maximumPoints);
  const sampledTimes =
    sampleCount === times.length
      ? times
      : Array.from(
          { length: sampleCount },
          (_, index) => times[Math.round((index * (times.length - 1)) / (sampleCount - 1))] ?? 0,
        );

  return sampledTimes.map((timeMs) => {
    const vmLoads: TimelinePoint["vmLoads"] = {};
    for (let index = 0; index < fleet.length; index += 1) {
      const type = fleet[index];
      if (!type) continue;
      const vmId = `vm-${index}-${type.id}`;
      let cpuUsed = 0;
      let memoryUsed = 0;
      for (const task of result.completedTasks) {
        if (task.vmId === vmId && task.startedAtMs <= timeMs && task.completedAtMs > timeMs) {
          cpuUsed += task.cpuCores;
          memoryUsed += task.memoryMiB;
        }
      }
      vmLoads[vmId] = {
        cpuPercent: Math.min(100, (cpuUsed / type.cpuCores) * 100),
        memoryPercent: Math.min(100, (memoryUsed / type.memoryMiB) * 100),
      };
    }

    const pendingTasks = arrivalEvents.reduce((count, event) => {
      if (event.timeMs > timeMs || event.type !== "arrival") return count;
      const task = taskById.get(event.task.id);
      if (
        !task ||
        !fleet.some((vm) => vm.cpuCores >= task.cpuCores && vm.memoryMiB >= task.memoryMiB)
      )
        return count;
      const startedAtMs = starts.get(task.id);
      return startedAtMs === undefined || startedAtMs > timeMs ? count + 1 : count;
    }, 0);
    return { timeMs, pendingTasks, vmLoads };
  });
}
