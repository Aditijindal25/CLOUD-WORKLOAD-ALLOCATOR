# Course Report: Utility-Based Cloud Workload Allocator

## 1. Introduction

Cloud workload placement affects response time, SLO attainment, resource balance, and operating cost. This case study implements a discrete-event model of task arrivals and heterogeneous VMs, then compares a utility-based scheduler with baseline policies.

## 2. Problem Formulation

Each task has CPU and RAM demand, duration, priority, arrival time, and a relative deadline. Each VM type has CPU/RAM capacity, speed factor, hourly price, and startup-delay metadata. At dispatch, a task can run only on a ready VM with enough free CPU and RAM. Work that fits some VM but cannot run now is queued; work larger than every VM is unschedulable.

Metrics include response, waiting, and execution time; p50/p95/p99 response; SLO violation rates; task-attributed and provisioned costs; CPU/RAM utilization; fragmentation; and throughput.

## 3. Agent Design

The scheduler is utility-based because it ranks multiple feasible actions across competing objectives. A reflex rule can encode a fixed ordering, and a goal-based policy can test feasibility or an SLO threshold, but neither naturally expresses configurable preferences among latency, cost, fragmentation, and deadline slack. Utility weights make those preferences explicit. Latency-first, cost-first, balanced, and custom weights are supported.

## 4. Implementation

The simulator uses a binary min-heap ordered by event time, event-kind priority (completion, start, arrival), then insertion sequence. Seed derivation separates arrival, duration, and resource-size streams. Dispatch reserves CPU and RAM before a start event. FIFO is the default pending policy; backfill may start later queued tasks that fit current free capacity.

The metrics module derives measurements from `SimulationResult`. The harness shares fixed seeded task arrays across schedulers and writes raw/aggregate JSON and CSV, paired comparisons, and Pareto data. The dashboard runs live simulation in a Worker and displays experiment artifacts; it does not manage a real cloud.

## 5. Experiments

The configured evaluation uses 30 seeds, 50%/80%/95% offered-load targets, FIFO and backfill, ten scheduler choices, weight sweeps, utility-term ablations, fixed-reference normalization comparison, and sensitivity for burstiness and VM mix. Each generated task set contains at least 2,500 tasks. Warm-up and statistical methods are detailed in ADR 0003. Paired intervals and effect sizes are emphasized; p-values are approximate.

## 6. Results

<!-- GENERATED_RESULTS:START -->

| Offered load | Queue    |   Balanced utility p95 (95% CI) | Utility SLO violations | Best p95 scheduler                 | Lowest task-cost scheduler     |
| -----------: | -------- | ------------------------------: | ---------------------: | ---------------------------------- | ------------------------------ |
|          50% | fifo     |   1,988.6 ms [1,968.5, 2,008.6] |                  0.16% | utility-latency-first (1,979.5 ms) | utility-cost-first ($0.051032) |
|          50% | backfill |   1,983.9 ms [1,964.4, 2,003.4] |                  0.11% | utility-latency-first (1,970.6 ms) | utility-cost-first ($0.050993) |
|          80% | fifo     |   2,579.4 ms [2,449.3, 2,709.5] |                 21.23% | utility-latency-first (2,578.8 ms) | utility-cost-first ($0.054484) |
|          80% | backfill |   2,311.3 ms [2,263.2, 2,359.3] |                  7.97% | utility-balanced (2,311.3 ms)      | utility-cost-first ($0.054203) |
|          95% | fifo     | 10,107.1 ms [8,968.4, 11,245.7] |                 96.19% | best-fit (9,721.1 ms)              | utility-cost-first ($0.059299) |
|          95% | backfill |   3,668.7 ms [3,367.1, 3,970.3] |                 42.02% | power-of-two (3,664.9 ms)          | utility-cost-first ($0.059224) |

<!-- GENERATED_RESULTS:END -->

Targets are calibrated offered loads, not measured utilization. The 95% FIFO case is overloaded; backfill improves response behavior but does not eliminate SLO violations. Best-fit or power-of-two can beat balanced utility in some high-load comparisons. Cost-first trades response time for reduced task-attributed cost. These results are simulator-specific and synthetic, not cloud service guarantees.

## 7. Conclusion

The project provides a reproducible platform to compare scheduler policies and surface trade-offs without assuming one policy always wins. Synthetic workloads, missing real-cloud effects, approximate p-values, and modeled task cost limit conclusions. Future work should add public traces, autoscaling/preemption, and stronger inference.
