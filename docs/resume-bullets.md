- Built a deterministic cloud workload simulator and evaluated 10 scheduling policies across 30 seeds, 3 offered-load targets, and 2 queue policies.
- At 80% offered load under FIFO, balanced utility changed p95 response by -65.0 ms versus first-fit (paired 95% CI -102.5 to -27.6 ms).
- At 95% offered load with backfill, power-of-two measured 3,664.9 ms p95 versus balanced utility at 3,668.7 ms; reports this high-load baseline win rather than claiming utility always wins.

Source fields:

- Bullet 1: [results/aggregated.json](../results/aggregated.json) — distinct baseline scheduler values, seeds, loadTarget, and queuePolicy values.
- Bullet 2: [results/paired-comparisons.json](../results/paired-comparisons.json) — loadTarget 0.8, FIFO, responseTimeMs.p95, first-fit; utilityMinusBaseline mean and 95% CI fields.
- Bullet 3: [results/aggregated.json](../results/aggregated.json) — baseline rows at loadTarget 0.95 and backfill; responseP95Ms.mean fields.
