# ADR 0003: Load Calibration and Statistical Evaluation

- Status: Accepted
- Date: 2026-09-30

## Load Calibration

Offered load is defined as expected task CPU work divided by fleet effective CPU capacity. Effective capacity is `sum(vm.cpuCores * vm.speedFactor)`; expected task work is `mean(task.cpuCores) * mean(task.durationMs)`. Arrival rate is calibrated as `targetLoad * effectiveFleetCapacity * 1000 / (expectedTaskWork * meanArrivalMultiplierForHorizon)` tasks per second. The bursty multiplier is numerically averaged over one-second samples across the candidate horizon, including the diurnal and spike factors; this avoids bias from the simulation starting at midnight below the daily-average rate. The synthetic duration distribution is log-normal parameterized to preserve its configured arithmetic mean.

Each seed/configuration extends the arrival horizon deterministically until it contains at least 2,500 tasks. That same immutable generated task list is supplied to every scheduler in a paired comparison. The target percentages are offered-load estimates, not guarantees of realized utilization: heterogeneous CPU/RAM feasibility, speed placement, stochastic windows, SLO slack, and head-of-line blocking can materially change observed utilization and queueing. Results record task count, and the report must not describe target load as measured utilization.

## Statistical Methods

The default comparison uses at least 30 deterministic seeds per configuration and runs both FIFO and backfill. Per-seed means are aggregated with a two-sided 95% Student-t confidence interval for the mean (tabulated critical values through 30 degrees of freedom, normal limit thereafter). Utility-balanced is paired by seed against each baseline. The paired report includes the mean treatment-minus-baseline difference, its 95% interval, paired t statistic, Cohen's `dz`, and a two-sided p-value using the normal approximation to the t statistic; values below `1e-16` are floored at `1e-16` to avoid implying an exact zero probability. The p-value is therefore explicitly approximate; effect sizes and intervals are emphasized over thresholded significance.

Warm-up excludes tasks whose arrival precedes the cutoff from response, waiting, execution, SLO, fragmentation, and throughput task cohorts. Task-attributed cost and utilization integrate only execution/resource-time overlap after warm-up; provisioned cost is prorated to post-warm-up VM uptime. Task response and SLO results for tasks admitted after warm-up include their complete outcomes, including execution extending into drain time; total run throughput divides admitted measured tasks by elapsed measurement-to-drain time.

## Sensitivity and Ablations

Weight sweep evaluates five documented weight vectors. The ablation suite zeros each term in turn and also compares fixed reference-scale normalization against per-candidate min-max normalization. Sensitivity varies burstiness and compute-heavy/memory-heavy VM mixes. These are exploratory scenario contrasts; absent a pre-registered hypothesis and correction across multiple comparisons, p-values are descriptive rather than confirmatory.
