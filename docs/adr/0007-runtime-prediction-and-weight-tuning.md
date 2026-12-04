# ADR 0007: Runtime Prediction and Weight Tuning

- Status: Accepted
- Date: 2026-10-05

## Decision

Add an independent ridge linear regression model over natural-log task duration. Features are CPU cores, memory GiB, priority rank, and CPU-by-memory task size. The serialized model records coefficients, scaling parameters, training seeds, and example count. Predictive utility supplies predicted duration only to utility scoring; the simulator continues to execute the original task with true duration.

Use disjoint seed ranges for learning studies: seeds 10,000–10,029 for model training and weight search, seeds 20,000–20,029 for held-out prediction/scheduler evaluation. The study validates disjointness and persists both seed lists. Random search samples the four-dimensional unit simplex deterministically and minimizes training-seed mean `0.5 * p95 / 10,000 ms + 0.5 * taskAttributedCostUsd / $0.10`. No held-out metric participates in model fitting or weight selection. Selected weights are then compared on held-out seeds to balanced utility and best-fit under FIFO and backfill.

Compare an oracle duration predictor, the learned model, and a deterministic multiplicative-noise wrapper around the learned model. The oracle is an upper-bound diagnostic, not an implementable predictor. Report MAE and R² on held-out task examples and paired scheduler effect intervals. If the feature set has no signal—as is expected when synthetic durations are independently sampled—report the lack of predictive gain rather than implying deployment value.

## Consequences

Linear regression is transparent, serializable as JSON, and fast enough for the local simulator, but cannot model arbitrary nonlinear interactions. Seed-level separation avoids task-level leakage. Random search is reproducible and simple, but its quality depends on candidate count and objective scales; Bayesian optimization is deferred until there is evidence that the objective merits extra machinery.