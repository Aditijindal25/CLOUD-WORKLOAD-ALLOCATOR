# ADR 0005: Utility Feature Normalization

- Status: Accepted
- Date: 2026-10-01

## Decision

The default utility policy min-max normalizes each penalty over the currently feasible VM candidates for the task. It is candidate-relative and needs no domain-wide calibration constants; singleton and all-equal sets map to zero so a nondiscriminating term cannot affect the ranking. Fixed reference scales remain an explicit ablation, not the default, because its decisions are sensitive to scale selection. The experiment harness compares both approaches.
