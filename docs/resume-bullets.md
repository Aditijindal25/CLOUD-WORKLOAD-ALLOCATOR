- Built a deterministic cloud workload simulator and evaluated 10 scheduling policies across 30 seeds, 3 offered-load targets, and 2 queue policies.
- At 80% offered load under FIFO, balanced utility changed p95 response by -65.0 ms versus first-fit (paired 95% CI -102.5 to -27.6 ms).
- Evaluated a CPU/RAM/priority runtime model on 48,352 held-out tasks (MAE 514.0 ms, R² -0.073); the result exposed weak feature signal in the synthetic duration source.

Source fields:

- Bullet 1: [results/aggregated.json](../results/aggregated.json) — distinct baseline scheduler values, seeds, loadTarget, and queuePolicy values.
- Bullet 2: [results/paired-comparisons.json](../results/paired-comparisons.json) — loadTarget 0.8, FIFO, responseTimeMs.p95, first-fit; utilityMinusBaseline mean and 95% CI fields.
- Bullet 3: [results/learning-summary.json](../results/learning-summary.json) — predictionQuality row name learned; sampleCount, maeMs, and rSquared fields.
