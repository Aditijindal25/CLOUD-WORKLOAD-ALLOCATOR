# Design Doc: Utility-Based Cloud Workload Allocator

## Summary

The default application is a beginner-friendly CA dashboard: it observes three simulated VMs, filters by CPU/RAM feasibility, and uses the existing best-fit scheduler to place a workload. The discrete-event simulator, additional schedulers, metrics, and experiment pipeline remain available as separate research tools, but are not part of the main dashboard flow.

## Goals

- Model arrivals, starts, completions, resource reservation, waiting, and fleet use without per-tick simulation.
- Demonstrate a clear observe, filter, select, update, and explain allocation cycle.
- Show VM capacities, used resources, available resources, allocation outcomes, and recent history.
- Keep the dashboard and allocation rule easy to explain; retain the larger simulator and research tools separately.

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
| CA dashboard         | Main-thread best-fit allocation                       | Full event simulation in the UI  | One local allocation is immediate and easy to explain; the research simulator remains separate.         |

## Trade-Offs

The CA dashboard uses the retained best-fit baseline: it filters infeasible VMs and minimizes the sum of remaining CPU and RAM capacity fractions. This simple rule treats the two resource percentages equally and resolves ties by VM ID. Allocations are held in page memory and reset on refresh; the UI is a local simulation, not a cloud controller.

## Evaluation Methodology

The harness targets 50%, 80%, and 95% offered CPU work relative to speed-adjusted fleet capacity. Each deterministic seed is extended to at least 2,500 tasks; each scheduler in a paired comparison receives the same task list. Ten scheduler choices run under FIFO and backfill. The 80% suite includes utility weight sweeps, term ablations, min-max/fixed-scale comparison, and sensitivity for burstiness and VM mix. Warm-up behavior is defined in ADR 0003. Aggregates include means and 95% Student-t intervals. Paired comparisons report mean treatment-minus-baseline differences, intervals, Cohen's $d_z$, and a normal-approximation p-value.

## Findings

<!-- GENERATED_FINDINGS:START -->

- At 80% offered load with FIFO, balanced utility minus first-fit p95 was -65.0 ms (95% CI -102.5 to -27.6 ms; 30 paired seeds). A CI crossing zero is inconclusive.
- At 95% offered load with backfill, power-of-two had lower p95 than balanced utility: 3,664.9 ms versus 3,668.7 ms (3.8 ms difference). Balanced-utility SLO violation rate was 42.02%.
- At the same 95%/backfill setting, utility-cost-first had the lowest task-attributed cost ($0.059224); balanced utility was $0.060321.
- Duration prediction on 48,352 held-out tasks achieved MAE 514.0 ms and R² -0.073. Predictive-learned minus balanced-utility FIFO p95 was 6.9 ms (paired 95% CI -26.5 to 40.3 ms); the interval includes zero, so the scheduler difference is inconclusive. The current synthetic duration source is independent of the available task features, so no predictive benefit is demonstrated.

<!-- GENERATED_FINDINGS:END -->

These results describe this simulator configuration only. The 95% FIFO regime is overloaded; backfill improves response behavior but SLO violations remain high. Some baselines beat balanced utility at high load, so utility is not a universal winner.

### Runtime Predictor and Tuning

The duration model is trained on disjoint training seeds and evaluated on held-out seeds. It predicts log-duration from CPU demand, RAM demand, priority, and their size interaction. The tuned utility weights minimize a documented normalized p95/cost objective on training seeds only. Predictive utility changes scheduler ranking inputs only; simulator execution duration remains the true task duration.

<!-- GENERATED_LEARNING:START -->

Run `npm run learning` to populate held-out prediction and tuning results from `results/learning-summary.json`.
<!-- GENERATED_LEARNING:END -->

## Threats to Validity

- **Workload validity:** synthetic sizes, durations, and arrival modulation do not reproduce all cluster traces or correlations.
- **Model validity:** network, disk, noisy-neighbor effects, VM failure, autoscaling delay, preemption, and real billing are absent.
- **Calibration:** offered CPU load is expected work divided by speed-adjusted capacity; CPU/RAM feasibility and queue policy change realized use.
- **Statistical inference:** 30 seeds are a starting point; p-values are approximate and multiple comparisons are not corrected.
- **Metric allocation:** task cost is a modeled resource-share allocation, not marginal provider spend.

## Operational Notes

GitHub Actions runs `npm ci`, lint, format check, typecheck, tests, and production build. This workspace has no Git metadata: initialize a repository, add a remote, and push to activate CI.
