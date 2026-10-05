import {
  BestFitScheduler,
  KubernetesFilterScoreScheduler,
  LeastLoadedScheduler,
  PowerOfTwoChoicesScheduler,
  RoundRobinScheduler,
  SeededRandomScheduler,
} from "../../../src/agents/baselines";
import { FirstFitScheduler } from "../../../src/agents/first-fit";
import { UtilityScheduler } from "../../../src/agents/utility";
import type { Scheduler } from "../../../src/core/types";
import type { SchedulerId, UtilityWeightControls } from "./types";

export const SCHEDULERS: readonly { id: SchedulerId; label: string; utility: boolean }[] = [
  { id: "first-fit", label: "First-fit", utility: false },
  { id: "random", label: "Seeded random", utility: false },
  { id: "round-robin", label: "Round-robin", utility: false },
  { id: "least-loaded", label: "Least-loaded", utility: false },
  { id: "best-fit", label: "Best-fit", utility: false },
  { id: "power-of-two", label: "Power of two choices", utility: false },
  { id: "kubernetes-filter-score", label: "Kubernetes filter-score", utility: false },
  { id: "utility-latency-first", label: "Utility: latency-first", utility: true },
  { id: "utility-cost-first", label: "Utility: cost-first", utility: true },
  { id: "utility-balanced", label: "Utility: balanced", utility: true },
  { id: "utility-custom", label: "Utility: custom weights", utility: true },
];

export function createScheduler(
  id: SchedulerId,
  seed: number,
  weights: UtilityWeightControls,
): Scheduler {
  switch (id) {
    case "first-fit":
      return new FirstFitScheduler();
    case "random":
      return new SeededRandomScheduler(seed);
    case "round-robin":
      return new RoundRobinScheduler();
    case "least-loaded":
      return new LeastLoadedScheduler();
    case "best-fit":
      return new BestFitScheduler();
    case "power-of-two":
      return new PowerOfTwoChoicesScheduler(seed);
    case "kubernetes-filter-score":
      return new KubernetesFilterScoreScheduler();
    case "utility-latency-first":
      return new UtilityScheduler({ preset: "latency-first" });
    case "utility-cost-first":
      return new UtilityScheduler({ preset: "cost-first" });
    case "utility-balanced":
      return new UtilityScheduler({ preset: "balanced" });
    case "utility-custom":
      return new UtilityScheduler({ weights });
  }
}
