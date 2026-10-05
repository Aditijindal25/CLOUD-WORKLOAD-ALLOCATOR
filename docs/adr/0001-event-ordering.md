# ADR 0001: Deterministic Event Ordering and Pending Dispatch

- Status: Accepted
- Date: 2026-09-30

## Context

The simulator processes several kinds of events at integer simulation times. Events at the same time can affect resource availability and therefore must have a stable, documented order. Pending tasks also need a simple policy for retry after resources become available.

## Decision

Use a binary min-heap ordered by event time, then event-type priority, then insertion sequence. At equal timestamps, process completions first, starts second, and arrivals third. Scale-up and scale-down events are reserved in the event model but are unused during Phase 1. All simulation times are integer milliseconds; effective task duration is `Math.ceil(durationMs / speedFactor)`.

Tasks that are individually feasible for at least one VM but cannot be placed immediately wait in a global FIFO queue. A task arriving while the queue is non-empty joins its tail. The queue is retried from its head after every completion; if the head cannot be dispatched, later tasks do not bypass it. Tasks that exceed every VM's total CPU or memory capacity are recorded as unschedulable.

The fleet is provisioned and ready at time zero for Phase 1. Each VM's provisioned duration spans the configured workload horizon or the final event time, whichever is later. Startup delays remain in VM metadata for a future scaling phase.

Provisioned cost is `provisionedMs * hourlyPriceUsd / 3,600,000`. Task-attributed cost for a task assigned to a VM is `runtimeMs * hourlyPriceUsd * average(cpuShare, memoryShare) / 3,600,000`, where `cpuShare = taskCpuCores / vmCpuCores` and `memoryShare = taskMemoryMiB / vmMemoryMiB`. The same task-attributed formula is used by the utility scheduler; per-VM task-attributed cost is the sum for its completed tasks. This allocates each task its average fraction of the VM's CPU and RAM capacity for its runtime, while provisioned cost separately accounts for the full fleet uptime.

`SimulationConfig.queuePolicy` defaults to `fifo`. With `backfill`, later waiting tasks may dispatch whenever they fit currently free capacity; remaining blocked tasks retain their relative order and are retried after each completion.

## Consequences

The stable ordering and FIFO policy make runs reproducible and easy to explain, at the cost of possible head-of-line blocking. The event heap costs `O(log E)` per insertion/removal, where `E` is the number of queued events. First-fit candidate selection scans at most `V` ready VMs, so a scheduling decision is `O(V)`.
