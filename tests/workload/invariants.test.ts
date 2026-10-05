import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { UtilityScheduler } from "../../src/agents/utility.js";
import { run } from "../../src/core/simulator.js";
import type { SimulationConfig, VmType, WorkloadConfig } from "../../src/core/types.js";
import { SyntheticWorkload } from "../../src/workload/synthetic.js";

describe("simulation invariants", () => {
  it("never exceeds VM capacity and accounts for every generated task", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1_000_000 }),
        fc.integer({ min: 1, max: 12 }),
        fc.integer({ min: 256, max: 8_192 }),
        (seed, cpuCores, memoryMiB) => {
          const workload: WorkloadConfig = {
            arrivalRatePerSecond: 8,
            bursty: seed % 2 === 0,
            meanDurationMs: 250,
            durationLogNormalSigma: 0.9,
            maxCpuCores: 16,
            maxMemoryMiB: 8_192,
          };
          const fleet: VmType[] = [
            {
              id: "property-vm",
              cpuCores,
              memoryMiB,
              speedFactor: 1,
              hourlyPriceUsd: 0.2,
              startupDelayMs: 0,
            },
          ];
          const config: SimulationConfig = {
            fleet,
            workload,
            scheduler: new UtilityScheduler(),
            seed,
            horizonMs: 1_000,
          };
          const generatedCount = [...new SyntheticWorkload(workload, seed).tasks(config.horizonMs)]
            .length;
          const result = run(config);

          for (const usage of result.vmUsage) {
            expect(usage.maxCpuCoresUsed).toBeLessThanOrEqual(usage.cpuCapacityCores);
            expect(usage.maxMemoryMiBUsed).toBeLessThanOrEqual(usage.memoryCapacityMiB);
          }
          expect(result.completedTasks.length + result.unschedulableTaskIds.length).toBe(
            generatedCount,
          );
          expect(new Set(result.completedTasks.map((task) => task.taskId)).size).toBe(
            result.completedTasks.length,
          );
        },
      ),
      { numRuns: 50 },
    );
  });
});
