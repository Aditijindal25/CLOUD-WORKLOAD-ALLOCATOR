import { describe, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runExperimentSuite } from "../../src/experiments/harness.js";

describe("experiment harness determinism", () => {
  it("repeats the full small-config experiment output exactly", async () => {
    const root = await mkdtemp(join(tmpdir(), "allocator-harness-"));
    try {
      const settings = {
        seeds: [91, 92],
        loadTargets: [0.5],
        queuePolicies: ["fifo"] as const,
        minimumTasks: 24,
        horizonMs: 2_000,
        outputDirectory: root,
        quiet: true,
      };
      const first = await runExperimentSuite(settings);
      const second = await runExperimentSuite(settings);
      expect(first).toEqual(second);
      expect(first.raw).toHaveLength(20);
      expect(first.raw.every((row) => row.taskCount >= 24)).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
