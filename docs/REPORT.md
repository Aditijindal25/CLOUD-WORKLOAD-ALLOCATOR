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

The metrics module derives measurements from `SimulationResult`. The harness shares fixed seeded task arrays across schedulers and writes raw/aggregate JSON and CSV, paired comparisons, and Pareto data. The default dashboard is now a simple CA allocation demo using three local VMs and the existing BestFitScheduler; the previous experiment UI modules remain in the repository but are not linked from the main page. The application does not manage a real cloud.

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

### Runtime Prediction and Tuning

<!-- GENERATED_LEARNING:START -->

Training seeds: 30; disjoint held-out seeds: 30. Tuned weights minimize the documented training-only normalized cost/p95 objective over 16 candidates.

| Queue    | Scheduler          |         p95 response (95% CI) |               Task cost (95% CI) | SLO violations (95% CI) |
| -------- | ------------------ | ----------------------------: | -------------------------------: | ----------------------: |
| fifo     | best-fit           | 2,555.1 ms [2,455.0, 2,655.3] | $0.055746 [$0.050067, $0.061426] | 19.25% [15.77%, 22.73%] |
| fifo     | predictive-learned | 2,558.2 ms [2,438.2, 2,678.2] | $0.056456 [$0.050670, $0.062242] | 20.79% [16.85%, 24.74%] |
| fifo     | predictive-noisy   | 2,549.0 ms [2,424.2, 2,673.8] | $0.056460 [$0.050661, $0.062259] | 20.48% [16.60%, 24.35%] |
| fifo     | predictive-perfect | 2,551.3 ms [2,439.5, 2,663.2] | $0.056508 [$0.050740, $0.062277] | 20.43% [16.84%, 24.03%] |
| fifo     | utility-balanced   | 2,551.3 ms [2,439.5, 2,663.2] | $0.056508 [$0.050740, $0.062277] | 20.43% [16.84%, 24.03%] |
| fifo     | utility-tuned      | 2,658.9 ms [2,567.4, 2,750.5] | $0.053050 [$0.047629, $0.058471] | 20.73% [17.34%, 24.12%] |
| backfill | best-fit           | 2,349.2 ms [2,305.9, 2,392.5] | $0.055597 [$0.049899, $0.061294] |    7.07% [6.00%, 8.15%] |
| backfill | predictive-learned | 2,299.8 ms [2,249.8, 2,349.8] | $0.056486 [$0.050705, $0.062267] |    7.62% [6.48%, 8.75%] |
| backfill | predictive-noisy   | 2,297.4 ms [2,250.7, 2,344.1] | $0.056451 [$0.050676, $0.062226] |    7.44% [6.37%, 8.50%] |
| backfill | predictive-perfect | 2,302.2 ms [2,250.8, 2,353.5] | $0.056575 [$0.050765, $0.062385] |    7.22% [6.17%, 8.26%] |
| backfill | utility-balanced   | 2,302.2 ms [2,250.8, 2,353.5] | $0.056575 [$0.050765, $0.062385] |    7.22% [6.17%, 8.26%] |
| backfill | utility-tuned      | 2,429.8 ms [2,392.9, 2,466.6] | $0.052801 [$0.047389, $0.058213] |    7.43% [6.36%, 8.50%] |

| Held-out prediction mode | MAE (ms) |     R² |  Tasks |
| ------------------------ | -------: | -----: | -----: |
| learned                  |    514.0 | -0.073 | 48,352 |

Selected training-only weights: latency 0.033, cost 0.522, fragmentation 0.229, SLO risk 0.216.
<!-- GENERATED_LEARNING:END -->

Predictive scheduling substitutes estimates only when scoring a placement. Actual simulated execution continues to use true generated duration. Training/test seed ranges are disjoint; random weight candidates are optimized on training seeds and evaluated only on held-out seeds.

See [ADR 0007](adr/0007-runtime-prediction-and-weight-tuning.md) for feature/split definitions and the objective.

## 7. Conclusion

The project provides a reproducible platform to compare scheduler policies and surface trade-offs without assuming one policy always wins. Synthetic workloads, missing real-cloud effects, approximate p-values, and modeled task cost limit conclusions. Future work should add public traces, autoscaling/preemption, and stronger inference.
