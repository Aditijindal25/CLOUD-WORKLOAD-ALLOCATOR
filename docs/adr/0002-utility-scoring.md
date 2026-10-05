# ADR 0002: Candidate-Normalized Utility Scheduler

- Status: Accepted
- Date: 2026-09-30

## Context

The scheduler must compare heterogeneous VMs on latency, task cost, resource fragmentation, and SLO risk while keeping configurable weights interpretable across metrics.

## Decision

For each task, compute four raw penalties for every currently feasible candidate:

- Latency: `ceil(task.durationMs / vm.speedFactor)`.
- Cost: task-attributed cost from ADR 0001.
- Fragmentation: absolute difference between the post-placement free CPU fraction and free RAM fraction.
- SLO risk: clamp `effectiveRuntimeMs / remainingDeadlineSlackMs` to `[0, 1]`; non-positive slack maps to `1`.

Normalize each penalty independently across that task's feasible candidates using min-max normalization: `(x - min) / (max - min)`. If there is one candidate or all candidate values are equal, assign normalized value `0` to that component for every candidate. Thus no division by zero occurs, and a component that cannot distinguish candidates does not affect their relative scores. Normalize non-negative weights to sum to one. Score each VM as the negative weighted sum of normalized penalties and select the highest score. Exact score ties choose the lexicographically lowest VM ID.

Presets are latency-first (`0.7, 0.1, 0.1, 0.1`), cost-first (`0.1, 0.7, 0.1, 0.1`), and balanced (`0.25` each), in latency, cost, fragmentation, SLO-risk order. Partial per-priority overrides replace preset values and are renormalized.

## Consequences

Scoring and per-feature min/max normalization are each `O(V)` in the number of feasible VMs, so a decision is `O(V)` time and `O(V)` temporary space. The normalization is task- and candidate-set-relative; scores are suitable for selecting a VM for one decision, not for comparing utility magnitudes across different tasks or candidate sets.
