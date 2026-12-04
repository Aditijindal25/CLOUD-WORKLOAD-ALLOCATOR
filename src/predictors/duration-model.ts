import type { PriorityClass, Task } from "../core/types.js";

export const DURATION_FEATURE_NAMES = [
  "cpuCores",
  "memoryGiB",
  "priorityRank",
  "resourceSize",
] as const;

export type DurationFeatures = [number, number, number, number];

export interface DurationExample {
  seed: number;
  taskId: string;
  task: Pick<Task, "cpuCores" | "memoryMiB" | "priority">;
  durationMs: number;
}

export interface SerializedDurationModel {
  version: 1;
  targetTransform: "natural-log";
  featureNames: typeof DURATION_FEATURE_NAMES;
  featureMeans: DurationFeatures;
  featureScales: DurationFeatures;
  coefficients: DurationFeatures;
  intercept: number;
  trainingSeeds: number[];
  trainingExampleCount: number;
  ridgeLambda: number;
}

export interface DurationPredictor {
  predictDurationMs(task: Pick<Task, "cpuCores" | "memoryMiB" | "priority">): number;
}

const PRIORITY_RANK: Record<PriorityClass, number> = {
  low: 0,
  normal: 1,
  high: 2,
};

export function durationFeatures(
  task: Pick<Task, "cpuCores" | "memoryMiB" | "priority">,
): DurationFeatures {
  const memoryGiB = task.memoryMiB / 1024;
  return [
    task.cpuCores,
    memoryGiB,
    PRIORITY_RANK[task.priority],
    task.cpuCores * memoryGiB,
  ];
}

function solveLinearSystem(matrix: number[][], vector: number[]): number[] {
  const size = vector.length;
  const augmented = matrix.map((row, index) => [...row, vector[index] ?? 0]);
  for (let pivot = 0; pivot < size; pivot += 1) {
    let bestRow = pivot;
    for (let row = pivot + 1; row < size; row += 1) {
      if (Math.abs(augmented[row]?.[pivot] ?? 0) > Math.abs(augmented[bestRow]?.[pivot] ?? 0)) {
        bestRow = row;
      }
    }
    [augmented[pivot], augmented[bestRow]] = [augmented[bestRow]!, augmented[pivot]!];
    const pivotValue = augmented[pivot]?.[pivot] ?? 0;
    if (Math.abs(pivotValue) < 1e-12) throw new RangeError("duration model design matrix is singular");
    for (let column = pivot; column <= size; column += 1) {
      augmented[pivot]![column] = (augmented[pivot]?.[column] ?? 0) / pivotValue;
    }
    for (let row = 0; row < size; row += 1) {
      if (row === pivot) continue;
      const factor = augmented[row]?.[pivot] ?? 0;
      for (let column = pivot; column <= size; column += 1) {
        augmented[row]![column] = (augmented[row]?.[column] ?? 0)
          - factor * (augmented[pivot]?.[column] ?? 0);
      }
    }
  }
  return augmented.map((row) => row[size] ?? 0);
}

export function trainDurationModel(
  examples: readonly DurationExample[],
  trainingSeeds: readonly number[],
  ridgeLambda = 1e-6,
): SerializedDurationModel {
  if (examples.length <= DURATION_FEATURE_NAMES.length) {
    throw new RangeError("training requires more examples than features");
  }
  if (trainingSeeds.length === 0) throw new RangeError("trainingSeeds cannot be empty");
  const allowedSeeds = new Set(trainingSeeds);
  if (examples.some((example) => !allowedSeeds.has(example.seed))) {
    throw new Error("training examples contain a seed outside the declared training split");
  }
  if (examples.some((example) => !(example.durationMs > 0) || !Number.isFinite(example.durationMs))) {
    throw new RangeError("training durations must be positive and finite");
  }

  const features = examples.map((example) => durationFeatures(example.task));
  const featureMeans = DURATION_FEATURE_NAMES.map((_, featureIndex) =>
    features.reduce((sum, row) => sum + row[featureIndex]!, 0) / features.length,
  ) as DurationFeatures;
  const featureScales = DURATION_FEATURE_NAMES.map((_, featureIndex) => {
    const variance = features.reduce(
      (sum, row) => sum + (row[featureIndex]! - featureMeans[featureIndex]!) ** 2,
      0,
    ) / features.length;
    return Math.sqrt(variance) || 1;
  }) as DurationFeatures;

  const design = features.map((row) => [
    1,
    ...row.map((value, index) => (value - featureMeans[index]!) / featureScales[index]!),
  ]);
  const target = examples.map((example) => Math.log(example.durationMs));
  const parameterCount = DURATION_FEATURE_NAMES.length + 1;
  const gram = Array.from({ length: parameterCount }, () => Array<number>(parameterCount).fill(0));
  const cross = Array<number>(parameterCount).fill(0);
  for (let sample = 0; sample < design.length; sample += 1) {
    const row = design[sample]!;
    for (let left = 0; left < parameterCount; left += 1) {
      cross[left] = cross[left]! + row[left]! * target[sample]!;
      for (let right = 0; right < parameterCount; right += 1) {
        gram[left]![right] = gram[left]![right]! + row[left]! * row[right]!;
      }
    }
  }
  for (let parameter = 1; parameter < parameterCount; parameter += 1) {
    gram[parameter]![parameter] = (gram[parameter]![parameter] ?? 0) + ridgeLambda;
  }
  const parameters = solveLinearSystem(gram, cross);

  return {
    version: 1,
    targetTransform: "natural-log",
    featureNames: DURATION_FEATURE_NAMES,
    featureMeans,
    featureScales,
    intercept: parameters[0] ?? 0,
    coefficients: parameters.slice(1) as DurationFeatures,
    trainingSeeds: [...new Set(trainingSeeds)].sort((left, right) => left - right),
    trainingExampleCount: examples.length,
    ridgeLambda,
  };
}

export class LinearDurationModel implements DurationPredictor {
  constructor(readonly serialized: SerializedDurationModel) {}

  predictDurationMs(task: Pick<Task, "cpuCores" | "memoryMiB" | "priority">): number {
    const features = durationFeatures(task);
    const predictedLogDuration = features.reduce(
      (sum, feature, index) => sum
        + this.serialized.coefficients[index]!
          * ((feature - this.serialized.featureMeans[index]!) / this.serialized.featureScales[index]!),
      this.serialized.intercept,
    );
    const predictedDuration = Math.exp(predictedLogDuration);
    return Math.max(1, Math.min(Number.MAX_SAFE_INTEGER, Math.round(predictedDuration)));
  }
}

export class OracleDurationPredictor implements DurationPredictor {
  predictDurationMs(task: Pick<Task, "cpuCores" | "memoryMiB" | "priority"> & { durationMs?: number }): number {
    if (task.durationMs === undefined) {
      throw new Error("oracle predictor requires the task's true duration");
    }
    return task.durationMs;
  }
}

function stableStringHash(value: string): number {
  let hash = 2_166_136_261;
  for (const character of value) hash = Math.imul(hash ^ character.charCodeAt(0), 16_777_619) >>> 0;
  return hash >>> 0;
}

export class NoisyDurationPredictor implements DurationPredictor {
  constructor(
    private readonly base: DurationPredictor,
    private readonly relativeNoiseSigma: number,
    private readonly seed: number,
  ) {
    if (!(relativeNoiseSigma >= 0) || !Number.isFinite(relativeNoiseSigma)) {
      throw new RangeError("relativeNoiseSigma must be non-negative and finite");
    }
  }

  predictDurationMs(task: Pick<Task, "cpuCores" | "memoryMiB" | "priority"> & { id?: string }): number {
    const hash = stableStringHash(`${this.seed}:${task.id ?? "anonymous"}`);
    const first = Math.max((hash + 1) / 4_294_967_297, Number.EPSILON);
    const secondHash = Math.imul(hash ^ (hash >>> 16), 2_246_822_519) >>> 0;
    const second = secondHash / 4_294_967_296;
    const gaussian = Math.sqrt(-2 * Math.log(first)) * Math.cos(2 * Math.PI * second);
    return Math.max(
      1,
      Math.round(this.base.predictDurationMs(task) * Math.exp(this.relativeNoiseSigma * gaussian)),
    );
  }
}