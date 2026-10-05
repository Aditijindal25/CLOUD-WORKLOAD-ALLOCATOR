# ADR 0006: FIFO and Backfill Queue Policies

- Status: Accepted
- Date: 2026-10-01

## Decision

FIFO is the default because it is easy to reason about and preserves arrival order, but a blocked head task can cause head-of-line delay. Backfill permits later tasks to start when they fit free CPU and RAM while retaining the relative order of tasks still waiting. Both policies are selectable and are evaluated on identical seeded workloads; backfill may improve utilization and response time but does not guarantee fairness or prevent starvation of large tasks.
