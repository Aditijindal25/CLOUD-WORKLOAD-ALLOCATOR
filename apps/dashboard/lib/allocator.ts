import { BestFitScheduler } from "../../../src/agents/baselines";
import type { Task, VmSnapshot } from "../../../src/core/types";

export interface VirtualMachine {
  id: string;
  name: string;
  cpuCapacityCores: number;
  usedCpuCores: number;
  memoryCapacityGiB: number;
  usedMemoryGiB: number;
}

export interface WorkloadRequest {
  name: string;
  cpuCores: number;
  memoryGiB: number;
}

export interface AllocationRecord {
  id: string;
  workloadName: string;
  vmName: string;
  cpuCores: number;
  memoryGiB: number;
  status: "Allocated" | "Rejected";
  explanation: string;
}

export interface AllocationResult {
  virtualMachines: VirtualMachine[];
  record: AllocationRecord;
}

let nextAllocationId = 1;

export function createVirtualMachines(): VirtualMachine[] {
  return [
    {
      id: "vm-1",
      name: "VM-1 · Large",
      cpuCapacityCores: 8,
      usedCpuCores: 0,
      memoryCapacityGiB: 16,
      usedMemoryGiB: 0,
    },
    {
      id: "vm-2",
      name: "VM-2 · Medium",
      cpuCapacityCores: 4,
      usedCpuCores: 0,
      memoryCapacityGiB: 8,
      usedMemoryGiB: 0,
    },
    {
      id: "vm-3",
      name: "VM-3 · Small",
      cpuCapacityCores: 2,
      usedCpuCores: 0,
      memoryCapacityGiB: 4,
      usedMemoryGiB: 0,
    },
  ];
}

function toSnapshot(vm: VirtualMachine): VmSnapshot {
  return {
    id: vm.id,
    status: "ready",
    totalCpuCores: vm.cpuCapacityCores,
    freeCpuCores: vm.cpuCapacityCores - vm.usedCpuCores,
    totalMemoryMiB: vm.memoryCapacityGiB * 1024,
    freeMemoryMiB: (vm.memoryCapacityGiB - vm.usedMemoryGiB) * 1024,
    speedFactor: 1,
    hourlyPriceUsd: 0,
    runningTasks: 0,
    queuedWorkMs: 0,
    estimatedStartDelayMs: 0,
  };
}

function createTask(workload: WorkloadRequest): Task {
  return {
    id: `workload-${workload.name}`,
    arrivalTimeMs: 0,
    cpuCores: workload.cpuCores,
    memoryMiB: workload.memoryGiB * 1024,
    durationMs: 1,
    priority: "normal",
    deadlineMs: 1,
  };
}

function rejected(
  virtualMachines: VirtualMachine[],
  workload: WorkloadRequest,
  explanation: string,
): AllocationResult {
  return {
    virtualMachines,
    record: {
      id: `allocation-${nextAllocationId++}`,
      workloadName: workload.name.trim() || "Unnamed workload",
      vmName: "None",
      cpuCores: workload.cpuCores,
      memoryGiB: workload.memoryGiB,
      status: "Rejected",
      explanation,
    },
  };
}

function remainingResourceScore(vm: VmSnapshot, task: Task): number {
  return (
    (vm.freeCpuCores - task.cpuCores) / vm.totalCpuCores +
    (vm.freeMemoryMiB - task.memoryMiB) / vm.totalMemoryMiB
  );
}

export function allocateWorkload(
  virtualMachines: VirtualMachine[],
  workload: WorkloadRequest,
): AllocationResult {
  if (!workload.name.trim()) {
    return rejected(virtualMachines, workload, "Workload name cannot be empty.");
  }
  if (!Number.isFinite(workload.cpuCores) || workload.cpuCores <= 0) {
    return rejected(virtualMachines, workload, "CPU requirement must be a positive number.");
  }
  if (!Number.isFinite(workload.memoryGiB) || workload.memoryGiB <= 0) {
    return rejected(virtualMachines, workload, "RAM requirement must be a positive number.");
  }

  const task = createTask(workload);
  const suitableVms = virtualMachines
    .map(toSnapshot)
    .filter((vm) => vm.freeCpuCores >= task.cpuCores && vm.freeMemoryMiB >= task.memoryMiB);

  if (suitableVms.length === 0) {
    return rejected(
      virtualMachines,
      workload,
      "No VM has enough free CPU and RAM for this workload. Try smaller requirements.",
    );
  }

  const selectedVmId = new BestFitScheduler().chooseVm(task, suitableVms);
  const selectedVm = virtualMachines.find((vm) => vm.id === selectedVmId);
  const selectedSnapshot = suitableVms.find((vm) => vm.id === selectedVmId);
  if (!selectedVm || !selectedSnapshot) {
    return rejected(virtualMachines, workload, "The agent could not select a suitable VM.");
  }

  const score = remainingResourceScore(selectedSnapshot, task);
  const updatedVirtualMachines = virtualMachines.map((vm) =>
    vm.id === selectedVmId
      ? {
          ...vm,
          usedCpuCores: vm.usedCpuCores + workload.cpuCores,
          usedMemoryGiB: vm.usedMemoryGiB + workload.memoryGiB,
        }
      : vm,
  );

  return {
    virtualMachines: updatedVirtualMachines,
    record: {
      id: `allocation-${nextAllocationId++}`,
      workloadName: workload.name.trim() || "Unnamed workload",
      vmName: selectedVm.name,
      cpuCores: workload.cpuCores,
      memoryGiB: workload.memoryGiB,
      status: "Allocated",
      explanation: `${selectedVm.name} was selected because it fits the workload and leaves the least normalized unused capacity (score ${score.toFixed(2)}).`,
    },
  };
}
