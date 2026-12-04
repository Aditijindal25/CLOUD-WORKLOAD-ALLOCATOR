import { describe, expect, it } from "vitest";
import { assertDisjointSeeds, tuneUtilityWeights } from "../../src/experiments/learning-study.js";
import {
  LinearDurationModel,
  NoisyDurationPredictor,
  trainDurationModel,
  type DurationExample,
} from "../../src/predictors/duration-model.js";

const examples: DurationExample[] = Array.from({ length: 12 }, (_, index) => {
  const cpuCores = 1 + index % 4;
  const memoryMiB = 512 * (1 + (index % 5));
  return {
    seed: index < 8 ? 10 : 11,
    taskId: `task-${index}`,
    task: {
      cpuCores,
      memoryMiB,
      priority: index % 3 === 0 ? "high" : index % 2 === 0 ? "normal" : "low",
    },
    durationMs: 100 + cpuCores * 50 + memoryMiB / 16,
  };
});

describe("runtime predictor", () => {
  it("serializes and predicts deterministically", () => {
    const first = trainDurationModel(examples, [10, 11]);
    const second = trainDurationModel(examples, [10, 11]);
    const model = new LinearDurationModel(JSON.parse(JSON.stringify(first)) as typeof first);
    const task = { cpuCores: 3, memoryMiB: 2_048, priority: "high" as const };
    expect(first).toEqual(second);
    expect(model.predictDurationMs(task)).toBe(new LinearDurationModel(second).predictDurationMs(task));
    expect(model.predictDurationMs(task)).toBeGreaterThan(0);
  });

  it("rejects training examples from seeds outside the declared training split", () => {
    expect(() => trainDurationModel(examples, [10])).toThrow(/outside the declared training split/);
  });

  it("makes task-keyed multiplicative noise reproducible", () => {
    const model = new LinearDurationModel(trainDurationModel(examples, [10, 11]));
    const task = { cpuCores: 2, memoryMiB: 1_024, priority: "normal" as const, id: "stable-task" };
    const first = new NoisyDurationPredictor(model, 0.5, 77);
    const second = new NoisyDurationPredictor(model, 0.5, 77);
    expect(first.predictDurationMs(task)).toBe(second.predictDurationMs(task));
  });

  it("rejects overlapping train and held-out seeds", () => {
    expect(() => assertDisjointSeeds([10, 11], [11, 12])).toThrow(/overlap/);
    expect(() => assertDisjointSeeds([10, 11], [20, 21])).not.toThrow();
  });

  it("uses training seeds only when scoring random-search candidates", () => {
    const seeds = [10, 11, 12];
    const evaluatedSeeds: number[] = [];
    const search = tuneUtilityWeights(seeds, () => 0.5, 4, (weights, seed) => {
      evaluatedSeeds.push(seed);
      return weights.latency + seed / 100;
    });
    expect(evaluatedSeeds.every((seed) => seeds.includes(seed))).toBe(true);
    expect(search.trials).toHaveLength(4);
    expect(Object.values(search.selected).reduce((sum, weight) => sum + weight, 0)).toBeCloseTo(1);
    const repeated = tuneUtilityWeights(seeds, () => 0.5, 4, (weights, seed) =>
      weights.latency + seed / 100,
    );
    expect(repeated).toEqual(search);
  });
});