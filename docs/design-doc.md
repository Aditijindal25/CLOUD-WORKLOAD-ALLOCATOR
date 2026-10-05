# Design Doc: Utility-Based Cloud Workload Allocator

## Summary

This project evaluates a scheduler that maps heterogeneous tasks onto a heterogeneous VM fleet under CPU/RAM feasibility constraints. A discrete-event simulator supplies reproducible workloads and event ordering; schedulers share one interface; a metrics and experiment layer compares policies; a Next.js dashboard supports interactive runs and analysis.

## Goals

- Model arrivals, starts, completions, resource reservation, waiting, and fleet use without per-tick simulation.
- Compare interpretable scheduler policies using identical seeded workloads.
- Report response tails, costs, SLO outcomes, utilization, fragmentation, and throughput with uncertainty across seeds.
- Keep the dashboard responsive with a Worker and source experiment charts from generated results.

## Non-Goals

- Provision or control real cloud resources.
- Claim production savings or latency from synthetic traces.
- Implement autoscaling, spot preemption, public-trace parsing, or a distributed simulator.
- Treat approximate p-values as confirmatory evidence.

## Alternatives Considered

| Choice               | Selected approach                                     | Alternative                      | Rationale                                                                                               |
| -------------------- | ----------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Simulation           | Binary min-heap discrete events                       | Per-millisecond ticking          | Work scales with events rather than idle ticks; tie ordering is deterministic.                          |
| Scheduling objective | Weighted utility across four normalized penalties     | First-fit only / threshold goals | Utility ranks feasible actions under explicit latency/cost trade-offs; baselines remain for comparison. |
| Normalization        | Per-decision candidate min-max                        | Fixed global references          | Avoids arbitrary global units; fixed scales remain an ablation.                                         |
| Workload comparison  | Seeded immutable task arrays shared across schedulers | Independently sampled workloads  | Paired runs reduce workload variance in policy comparisons.                                             |
| UI execution         | Browser Web Worker                                    | Main-thread simulation           | Keeps the page responsive during computation.                                                           |

## Trade-Offs

Candidate-relative min-max scores rank alternatives for one task but are not cardinally comparable across different candidate sets. FIFO preserves order but can cause head-of-line delay; backfill can use currently free capacity but may delay large tasks. Task-attributed cost allocates an average share of VM CPU/RAM expense; provisioned cost separately charges fleet uptime. Dashboard playback samples the completed event trace to bound chart size.

## Evaluation Methodology

The harness targets 50%, 80%, and 95% offered CPU work relative to speed-adjusted fleet capacity. Each deterministic seed is extended to at least 2,500 tasks; each scheduler in a paired comparison receives the same task list. Ten scheduler choices run under FIFO and backfill. The 80% suite includes utility weight sweeps, term ablations, min-max/fixed-scale comparison, and sensitivity for burstiness and VM mix. Warm-up behavior is defined in ADR 0003. Aggregates include means and 95% Student-t intervals. Paired comparisons report mean treatment-minus-baseline differences, intervals, Cohen's $d_z$, and a normal-approximation p-value.

## Findings

<!-- GENERATED_FINDINGS:START -->

- At 80% offered load with FIFO, balanced utility minus first-fit p95 was -65.0 ms (95% CI -102.5 to -27.6 ms; 30 paired seeds). A CI crossing zero is inconclusive.
- At 95% offered load with backfill, power-of-two had lower p95 than balanced utility: 3,664.9 ms versus 3,668.7 ms (3.8 ms difference). Balanced-utility SLO violation rate was 42.02%.
- At the same 95%/backfill setting, utility-cost-first had the lowest task-attributed cost ($0.059224); balanced utility was $0.060321.

<!-- GENERATED_FINDINGS:END -->

These results describe this simulator configuration only. The 95% FIFO regime is overloaded; backfill improves response behavior but SLO violations remain high. Some baselines beat balanced utility at high load, so utility is not a universal winner.

## Threats to Validity

- **Workload validity:** synthetic sizes, durations, and arrival modulation do not reproduce all cluster traces or correlations.
- **Model validity:** network, disk, noisy-neighbor effects, VM failure, autoscaling delay, preemption, and real billing are absent.
- **Calibration:** offered CPU load is expected work divided by speed-adjusted capacity; CPU/RAM feasibility and queue policy change realized use.
- **Statistical inference:** 30 seeds are a starting point; p-values are approximate and multiple comparisons are not corrected.
- **Metric allocation:** task cost is a modeled resource-share allocation, not marginal provider spend.
- **Benchmark validity:** decisions/second depends on Node, CPU, and system load; it is not deployed capacity.

## Operational Notes

GitHub Actions runs `npm ci`, lint, format check, typecheck, tests, and production build. Docker uses a multi-stage production image. This workspace has no Git metadata: initialize a repository, add a remote, and push to activate CI.
