import { describe, expect, it } from "vitest";
import { allocateWorkload, createVirtualMachines } from "../../apps/dashboard/lib/allocator.js";

describe("CA workload allocator", () => {
  it("uses the existing best-fit agent and updates the selected VM resources", () => {
    const result = allocateWorkload(createVirtualMachines(), {
      name: "Small task",
      cpuCores: 1,
      memoryGiB: 2,
    });

    expect(result.record.status).toBe("Allocated");
    expect(result.record.vmName).toBe("VM-3 · Small");
    expect(result.virtualMachines[2]).toMatchObject({
      usedCpuCores: 1,
      usedMemoryGiB: 2,
    });
    expect(result.virtualMachines[0]).toMatchObject({
      usedCpuCores: 0,
      usedMemoryGiB: 0,
    });
  });

  it("rejects workloads that exceed all VM capacity without changing resources", () => {
    const fleet = createVirtualMachines();
    const result = allocateWorkload(fleet, {
      name: "Too large",
      cpuCores: 9,
      memoryGiB: 17,
    });

    expect(result.record.status).toBe("Rejected");
    expect(result.record.vmName).toBe("None");
    expect(result.record.explanation).toContain("No VM has enough free CPU and RAM");
    expect(result.virtualMachines).toEqual(fleet);
  });

  it("rejects a workload when only one resource requirement exceeds the fleet", () => {
    const fleet = createVirtualMachines();
    const tooMuchCpu = allocateWorkload(fleet, {
      name: "CPU-heavy task",
      cpuCores: 9,
      memoryGiB: 1,
    });
    const tooMuchRam = allocateWorkload(fleet, {
      name: "Memory-heavy task",
      cpuCores: 1,
      memoryGiB: 17,
    });

    expect(tooMuchCpu.record.status).toBe("Rejected");
    expect(tooMuchRam.record.status).toBe("Rejected");
    expect(tooMuchCpu.virtualMachines).toEqual(fleet);
    expect(tooMuchRam.virtualMachines).toEqual(fleet);
  });

  it("rejects zero or non-finite resource requirements", () => {
    const fleet = createVirtualMachines();
    const zeroCpu = allocateWorkload(fleet, { name: "Bad CPU", cpuCores: 0, memoryGiB: 1 });
    const invalidRam = allocateWorkload(fleet, {
      name: "Bad RAM",
      cpuCores: 1,
      memoryGiB: Number.NaN,
    });

    expect(zeroCpu.record.status).toBe("Rejected");
    expect(zeroCpu.record.explanation).toContain("CPU requirement");
    expect(invalidRam.record.status).toBe("Rejected");
    expect(invalidRam.record.explanation).toContain("RAM requirement");
    expect(zeroCpu.virtualMachines).toEqual(fleet);
    expect(invalidRam.virtualMachines).toEqual(fleet);
  });

  it("does not allocate when repeated requests exceed remaining free resources", () => {
    const first = allocateWorkload(createVirtualMachines(), {
      name: "First task",
      cpuCores: 2,
      memoryGiB: 4,
    });
    const second = allocateWorkload(first.virtualMachines, {
      name: "Second task",
      cpuCores: 2,
      memoryGiB: 4,
    });

    expect(first.record.status).toBe("Allocated");
    expect(second.record.status).toBe("Allocated");
    expect(second.record.vmName).toBe("VM-2 · Medium");
    expect(second.virtualMachines[2]).toMatchObject({
      usedCpuCores: 2,
      usedMemoryGiB: 4,
    });
  });
});
