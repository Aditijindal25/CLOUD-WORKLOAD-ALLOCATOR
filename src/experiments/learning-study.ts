import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { BestFitScheduler } from "../agents/baselines.js";
import { PredictiveUtilityScheduler } from "../agents/predictive-utility.js";
import { UtilityScheduler, type UtilityWeights } from "../agents/utility.js";
import type { Task } from "../core/types.js";
import {
  LinearDurationModel,
  NoisyDurationPredictor,
  OracleDurationPredictor,
  trainDurationModel,
  type DurationExample,
  type SerializedDurationModel,
} from "../predictors/duration-model.js";
import { calibratedWorkload, runOne } from "./harness.js";
import { estimateMean, pairedTTest } from "./statistics.js";

export const DEFAULT_TRAINING_SEEDS = Array.from({ length: 30 }, (_, index) => 10_000 + index);
export const DEFAULT_HELD_OUT_SEEDS = Array.from({ length: 30 }, (_, index) => 20_000 + index);
export const LEARNING_OBJECTIVE_REFERENCE = { p95ResponseMs: 10_000, taskCostUsd: 0.1 } as const;

export interface WeightSearchTrial {
  weights: UtilityWeights;
  meanObjective: number;
}

export interface LearningStudySettings {
  trainingSeeds?: readonly number[];
  heldOutSeeds?: readonly number[];
  candidateCount?: number;
  trainingMinimumTasks?: number;
  evaluationMinimumTasks?: number;
  horizonMs?: number;
  noiseSigma?: number;
  outputDirectory?: string;
  quiet?: boolean;
}

export interface PredictionQuality {
  name: "oracle" | "learned" | "learned-noisy";
  sampleCount: number;
  maeMs: number;
  rSquared: number;
}

export interface LearningEvaluationRow {
  seed: number;
  queuePolicy: "fifo" | "backfill";
  scheduler: string;
  taskCount: number;
  responseP95Ms: number;
  taskAttributedCostUsd: number;
  sloViolationRate: number;
}

export function assertDisjointSeeds(trainingSeeds: readonly number[], heldOutSeeds: readonly number[]): void {
  const training = new Set(trainingSeeds);
  if (training.size !== trainingSeeds.length) throw new Error("training seed list contains duplicates");
  if (new Set(heldOutSeeds).size !== heldOutSeeds.length) throw new Error("held-out seed list contains duplicates");
  const overlap = heldOutSeeds.filter((seed) => training.has(seed));
  if (overlap.length > 0) throw new Error(`training and held-out seeds overlap: ${overlap.join(", ")}`);
}

function examplesFromTasks(seed: number, tasks: readonly Task[]): DurationExample[] {
  return tasks.map((task) => ({
    seed,
    taskId: task.id,
    task: {
      cpuCores: task.cpuCores,
      memoryMiB: task.memoryMiB,
      priority: task.priority,
    },
    durationMs: task.durationMs,
  }));
}

function collectExamples(
  seeds: readonly number[],
  loadTarget: number,
  minimumTasks: number,
  horizonMs: number,
): DurationExample[] {
  return seeds.flatMap((seed) => {
    const generated = calibratedWorkload(loadTarget, seed, undefined, true, minimumTasks, horizonMs);
    return examplesFromTasks(seed, generated.tasks);
  });
}

function predictionQuality(
  name: PredictionQuality["name"],
  predictor: {
    predictDurationMs(
      task: DurationExample["task"] & { durationMs?: number; id?: string },
    ): number;
  },
  examples: readonly DurationExample[],
): PredictionQuality {
  if (examples.length === 0) throw new Error("cannot evaluate duration predictor on an empty split");
  const actual = examples.map((example) => example.durationMs);
  const predicted = examples.map((example) => {
    const predictionTask: DurationExample["task"] & { durationMs: number; id: string } = {
      ...example.task,
      durationMs: example.durationMs,
      id: example.taskId,
    };
    return predictor.predictDurationMs(predictionTask);
  });
  const mean = actual.reduce((sum, value) => sum + value, 0) / actual.length;
  const residualSumSquares = actual.reduce((sum, value, index) => sum + (value - predicted[index]!) ** 2, 0);
  const totalSumSquares = actual.reduce((sum, value) => sum + (value - mean) ** 2, 0);
  return {
    name,
    sampleCount: examples.length,
    maeMs: actual.reduce((sum, value, index) => sum + Math.abs(value - predicted[index]!), 0) / actual.length,
    rSquared: totalSumSquares === 0 ? 0 : 1 - residualSumSquares / totalSumSquares,
  };
}

function randomWeights(random: () => number): UtilityWeights {
  const draws = Array.from({ length: 4 }, () => -Math.log(Math.max(random(), Number.EPSILON)));
  const total = draws.reduce((sum, value) => sum + value, 0);
  return {
    latency: draws[0]! / total,
    cost: draws[1]! / total,
    fragmentation: draws[2]! / total,
    sloRisk: draws[3]! / total,
  };
}

export function tuneUtilityWeights(
  trainingSeeds: readonly number[],
  random: () => number,
  candidateCount: number,
  evaluateObjective: (weights: UtilityWeights, seed: number) => number,
): { selected: UtilityWeights; trials: WeightSearchTrial[] } {
  if (trainingSeeds.length === 0) throw new RangeError("weight tuning requires training seeds");
  if (!Number.isSafeInteger(candidateCount) || candidateCount < 1) {
    throw new RangeError("candidateCount must be a positive integer");
  }
  const trials = Array.from({ length: candidateCount }, () => {
    const weights = randomWeights(random);
    const meanObjective = trainingSeeds.reduce(
      (sum, seed) => sum + evaluateObjective(weights, seed),
      0,
    ) / trainingSeeds.length;
    return { weights, meanObjective };
  }).sort((left, right) => left.meanObjective - right.meanObjective);
  const selected = trials[0]?.weights;
  if (!selected) throw new Error("weight search did not produce a candidate");
  return { selected, trials };
}

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function objective(responseP95Ms: number, taskAttributedCostUsd: number): number {
  return 0.5 * (responseP95Ms / LEARNING_OBJECTIVE_REFERENCE.p95ResponseMs)
    + 0.5 * (taskAttributedCostUsd / LEARNING_OBJECTIVE_REFERENCE.taskCostUsd);
}

function meanByScheduler(rows: readonly LearningEvaluationRow[]): unknown[] {
  const keys = [...new Set(rows.map((row) => `${row.queuePolicy}|${row.scheduler}`))].sort();
  return keys.flatMap((key) => {
    const [queuePolicy, scheduler] = key.split("|");
    const group = rows.filter((row) => row.scheduler === scheduler && row.queuePolicy === queuePolicy);
    return (["responseP95Ms", "taskAttributedCostUsd", "sloViolationRate"] as const).map((metric) => ({
      queuePolicy,
      scheduler,
      metric,
      seeds: new Set(group.map((row) => row.seed)).size,
      ...estimateMean(group.map((row) => row[metric])),
    }));
  });
}

function pairedLearningComparisons(rows: readonly LearningEvaluationRow[]): unknown[] {
  const schedulerNames = [...new Set(rows.map((row) => row.scheduler))];
  const comparisons: unknown[] = [];
  for (const queuePolicy of ["fifo", "backfill"] as const) {
    const policyRows = rows.filter((row) => row.queuePolicy === queuePolicy);
    for (const baselineName of ["utility-balanced", "best-fit"] as const) {
      const baseline = policyRows.filter((row) => row.scheduler === baselineName).sort((a, b) => a.seed - b.seed);
      for (const treatmentName of schedulerNames.filter((name) => name.startsWith("predictive-") || name === "utility-tuned")) {
        const treatment = policyRows.filter((row) => row.scheduler === treatmentName).sort((a, b) => a.seed - b.seed);
        if (baseline.length !== treatment.length || baseline.some((row, index) => row.seed !== treatment[index]?.seed)) {
          throw new Error(`paired seed mismatch: ${treatmentName} versus ${baselineName}`);
        }
        for (const metric of ["responseP95Ms", "taskAttributedCostUsd", "sloViolationRate"] as const) {
          comparisons.push({
            queuePolicy,
            treatment: treatmentName,
            baseline: baselineName,
            metric,
            difference: pairedTTest(baseline.map((row) => row[metric]), treatment.map((row) => row[metric])),
          });
        }
      }
    }
  }
  return comparisons;
}

function rSquared(actual: readonly number[], predicted: readonly number[]): number {
  const mean = actual.reduce((sum, value) => sum + value, 0) / actual.length;
  const total = actual.reduce((sum, value) => sum + (value - mean) ** 2, 0);
  const residual = actual.reduce((sum, value, index) => sum + (value - predicted[index]!) ** 2, 0);
  return total === 0 ? 0 : 1 - residual / total;
}

function assertModelTrainingSeeds(model: SerializedDurationModel, allowedSeeds: readonly number[]): void {
  const allowed = new Set(allowedSeeds);
  const unauthorized = model.trainingSeeds.filter((seed) => !allowed.has(seed));
  if (unauthorized.length > 0) throw new Error(`model contains unauthorized training seeds: ${unauthorized.join(", ")}`);
}

export async function runLearningStudy(settings: LearningStudySettings = {}) {
  const trainingSeeds = settings.trainingSeeds ?? DEFAULT_TRAINING_SEEDS;
  const heldOutSeeds = settings.heldOutSeeds ?? DEFAULT_HELD_OUT_SEEDS;
  assertDisjointSeeds(trainingSeeds, heldOutSeeds);
  const candidateCount = settings.candidateCount ?? 16;
  const minimumTrainingTasks = settings.trainingMinimumTasks ?? 1_000;
  const minimumEvaluationTasks = settings.evaluationMinimumTasks ?? 2_500;
  const horizonMs = settings.horizonMs ?? 120_000;
  const noiseSigma = settings.noiseSigma ?? 0.5;

  const trainExamples = collectExamples(trainingSeeds, 0.5, minimumTrainingTasks, horizonMs);
  const testExamples = collectExamples(heldOutSeeds, 0.5, minimumTrainingTasks, horizonMs);
  const model = trainDurationModel(trainExamples, trainingSeeds);
  assertModelTrainingSeeds(model, trainingSeeds);
  const learnedPredictor = new LinearDurationModel(model);
  const noisyPredictor = new NoisyDurationPredictor(learnedPredictor, noiseSigma, 88_888);
  const predictorQuality = [
    predictionQuality("oracle", new OracleDurationPredictor(), testExamples),
    predictionQuality("learned", learnedPredictor, testExamples),
    predictionQuality("learned-noisy", noisyPredictor, testExamples),
  ];

  const trainingWorkloads = new Map(trainingSeeds.map((seed) => [
    seed,
    calibratedWorkload(0.8, seed, undefined, true, minimumEvaluationTasks, horizonMs),
  ]));
  const tuned = tuneUtilityWeights(trainingSeeds, seededRandom(71_903), candidateCount, (weights, seed) => {
    const generated = trainingWorkloads.get(seed);
    if (!generated) throw new Error(`training workload missing for seed ${seed}`);
    const row = runOne(
      "utility-tuning-candidate",
      new UtilityScheduler({ weights }),
      seed,
      0.8,
      "fifo",
      generated.tasks,
      generated.config,
      generated.horizonMs,
    );
    return objective(row.metrics.responseTimeMs.p95, row.metrics.taskAttributedCostUsd);
  });

  const heldOutWorkloads = new Map(heldOutSeeds.map((seed) => [
    seed,
    calibratedWorkload(0.8, seed, undefined, true, minimumEvaluationTasks, horizonMs),
  ]));
  const schedulers = [
    { name: "best-fit", create: () => new BestFitScheduler() },
    { name: "utility-balanced", create: () => new UtilityScheduler({ preset: "balanced" }) },
    { name: "utility-tuned", create: () => new UtilityScheduler({ weights: tuned.selected }) },
    {
      name: "predictive-perfect",
      create: () => new PredictiveUtilityScheduler(new OracleDurationPredictor(), { preset: "balanced" }),
    },
    {
      name: "predictive-learned",
      create: () => new PredictiveUtilityScheduler(learnedPredictor, { preset: "balanced" }),
    },
    {
      name: "predictive-noisy",
      create: (seed: number) => new PredictiveUtilityScheduler(
        new NoisyDurationPredictor(learnedPredictor, noiseSigma, seed),
        { preset: "balanced" },
      ),
    },
  ];
  const evaluationRows: LearningEvaluationRow[] = [];
  for (const seed of heldOutSeeds) {
    const generated = heldOutWorkloads.get(seed);
    if (!generated) throw new Error(`held-out workload missing for seed ${seed}`);
    for (const queuePolicy of ["fifo", "backfill"] as const) {
      for (const scheduler of schedulers) {
        const result = runOne(
          scheduler.name,
          scheduler.create(seed),
          seed,
          0.8,
          queuePolicy,
          generated.tasks,
          generated.config,
          generated.horizonMs,
        );
        evaluationRows.push({
          seed,
          queuePolicy,
          scheduler: scheduler.name,
          taskCount: result.taskCount,
          responseP95Ms: result.metrics.responseTimeMs.p95,
          taskAttributedCostUsd: result.metrics.taskAttributedCostUsd,
          sloViolationRate: result.metrics.sloViolationRate,
        });
      }
    }
  }

  const heldOutPredictions = testExamples.map((example) =>
    learnedPredictor.predictDurationMs(example.task),
  );
  const heldOutActual = testExamples.map((example) => example.durationMs);
  const modelReport = {
    ...model,
    heldOutSeeds: [...heldOutSeeds],
    predictionQuality,
    learnedPredictorHeldOutMaeMs: predictorQuality.find((entry) => entry.name === "learned")?.maeMs ?? 0,
    learnedPredictorHeldOutRSquared: rSquared(heldOutActual, heldOutPredictions),
  };
  const trainingTaskSeeds = [...new Set(trainExamples.map((example) => example.seed))];
  if (trainingTaskSeeds.some((seed) => heldOutSeeds.includes(seed))) {
    throw new Error("held-out seed leakage detected in predictor training examples");
  }
  const output = {
    metadata: {
      loadTarget: 0.8,
      queuePolicies: ["fifo", "backfill"],
      trainingSeeds: [...trainingSeeds],
      heldOutSeeds: [...heldOutSeeds],
      trainingTaskCount: trainExamples.length,
      predictorTestTaskCount: testExamples.length,
      evaluationSeeds: heldOutSeeds.length,
      minimumTrainingTasksPerSeed: minimumTrainingTasks,
      minimumEvaluationTasksPerSeed: minimumEvaluationTasks,
      predictorFeatureNames: model.featureNames,
      predictorTarget: "durationMs; trained on natural-log duration",
      noiseSigma,
      weightSearch: {
        method: "deterministic random search over the four-dimensional unit simplex",
        candidateCount,
        trainingQueuePolicy: "fifo",
        trainingLoadTarget: 0.8,
        objective: "training-seed mean of 0.5 * (p95ResponseMs / 10000 ms) + 0.5 * (taskAttributedCostUsd / $0.10 per run)",
        selectedWeights: tuned.selected,
        selectedMeanObjective: tuned.trials[0]?.meanObjective ?? 0,
        trials: tuned.trials,
      },
    },
    model: modelReport,
    predictionQuality,
    evaluationRows,
    aggregated: meanByScheduler(evaluationRows),
    pairedComparisons: pairedLearningComparisons(evaluationRows),
  };

  const outputDirectory = resolve(settings.outputDirectory ?? "results");
  await mkdir(outputDirectory, { recursive: true });
  await writeFile(resolve(outputDirectory, "runtime-predictor.json"), `${JSON.stringify(modelReport, null, 2)}\n`);
  await writeFile(resolve(outputDirectory, "learning-summary.json"), `${JSON.stringify(output, null, 2)}\n`);
  if (!settings.quiet) {
    console.log("Runtime predictor quality on held-out seeds:");
    console.table(predictorQuality);
    console.log("Weight search selected on training seeds only:");
    console.log(tuned.selected);
    console.log(`Training objective: ${tuned.trials[0]?.meanObjective ?? 0}`);
    console.log("Held-out scheduler metrics, both queue policies:");
    console.table(output.aggregated);
  }
  return output;
}