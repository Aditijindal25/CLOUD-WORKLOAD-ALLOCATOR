# ADR 0004: Event Queue Data Structure

- Status: Accepted
- Date: 2026-10-01

## Decision

The simulator uses a binary min-heap ordered by timestamp, event-kind priority, and insertion sequence. This preserves deterministic completion/start/arrival ordering while each insertion and removal costs `O(log E)` for `E` queued events. A sorted array would make insertion `O(E)`; a per-tick loop would do work when no event occurs. The heap is the smallest structure that supports the event volume and ordering contract without introducing an external runtime dependency.
