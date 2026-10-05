import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import prettier from "prettier";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const rootDirectory = path.resolve(scriptDirectory, "..");
const resultsDirectory = path.join(rootDirectory, "results");

async function readJson(name, optional = false) {
  try {
    return JSON.parse(await readFile(path.join(resultsDirectory, name), "utf8"));
  } catch (error) {
    if (optional && error?.code === "ENOENT") return null;
    throw error;
  }
}

function fixed(value, digits = 1) {
  return Number(value).toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function money(value) {
  return `$${Number(value).toFixed(6)}`;
}

function percent(value) {
  return `${(Number(value) * 100).toFixed(2)}%`;
}

function baselineRows(aggregated) {
  return aggregated.filter((row) => row.kind === "baseline" && row.scenario === "base");
}

function resultTable(aggregated) {
  const rows = baselineRows(aggregated);
  const loads = [...new Set(rows.map((row) => row.loadTarget))].sort((a, b) => a - b);
  const policies = ["fifo", "backfill"];
  const lines = [
    "| Offered load | Queue | Balanced utility p95 (95% CI) | Utility SLO violations | Best p95 scheduler | Lowest task-cost scheduler |",
    "| ---: | --- | ---: | ---: | --- | --- |",
  ];

  for (const load of loads) {
    for (const policy of policies) {
      const group = rows.filter((row) => row.loadTarget === load && row.queuePolicy === policy);
      const balanced = group.find((row) => row.scheduler === "utility-balanced");
      if (!balanced || group.length === 0) continue;
      const fastest = [...group].sort(
        (a, b) => a.metrics.responseP95Ms.mean - b.metrics.responseP95Ms.mean,
      )[0];
      const cheapest = [...group].sort(
        (a, b) => a.metrics.taskAttributedCostUsd.mean - b.metrics.taskAttributedCostUsd.mean,
      )[0];
      if (!fastest || !cheapest) continue;
      const p95 = balanced.metrics.responseP95Ms;
      lines.push(
        `| ${Math.round(load * 100)}% | ${policy} | ${fixed(p95.mean)} ms [${fixed(p95.lower95)}, ${fixed(p95.upper95)}] | ${percent(balanced.metrics.sloViolationRate.mean)} | ${fastest.scheduler} (${fixed(fastest.metrics.responseP95Ms.mean)} ms) | ${cheapest.scheduler} (${money(cheapest.metrics.taskAttributedCostUsd.mean)}) |`,
      );
    }
  }
  return lines.join("\n");
}

function benchmarkTable(benchmark) {
  if (!benchmark) return "Run `npm run benchmark` to generate `results/benchmark.json`.";
  const lines = [
    `Environment: Node ${benchmark.nodeVersion}, ${benchmark.platform}/${benchmark.architecture}. Median of ${benchmark.sampleCount} timed samples (target ${benchmark.targetSampleDurationMs} ms) after ${benchmark.warmupDecisionsPerSample} warm-up decisions.`,
    "",
    "| VM candidates | First-fit decisions/s | Best-fit decisions/s | Power-of-two decisions/s | Utility-balanced decisions/s |",
    "| ---: | ---: | ---: | ---: | ---: |",
  ];
  for (const vmCount of [...new Set(benchmark.results.map((row) => row.vmCount))].sort(
    (a, b) => a - b,
  )) {
    const value = (scheduler) =>
      benchmark.results.find((row) => row.vmCount === vmCount && row.scheduler === scheduler);
    const rates = ["first-fit", "best-fit", "power-of-two-choices", "utility-balanced"].map(
      (scheduler) => {
        const row = value(scheduler);
        return row ? Math.round(row.medianDecisionsPerSecond).toLocaleString("en-US") : "n/a";
      },
    );
    lines.push(`| ${vmCount} | ${rates.join(" | ")} |`);
  }
  return lines.join("\n");
}

function findings(aggregated, paired) {
  const rows = baselineRows(aggregated);
  const pairedRow = paired.find(
    (row) =>
      row.kind === "baseline" &&
      row.loadTarget === 0.8 &&
      row.queuePolicy === "fifo" &&
      row.metric === "responseTimeMs.p95" &&
      row.baseline === "first-fit",
  );
  const highLoad = rows.filter((row) => row.loadTarget === 0.95 && row.queuePolicy === "backfill");
  const balancedHigh = highLoad.find((row) => row.scheduler === "utility-balanced");
  const fastestHigh = [...highLoad].sort(
    (a, b) => a.metrics.responseP95Ms.mean - b.metrics.responseP95Ms.mean,
  )[0];
  const cheapestHigh = [...highLoad].sort(
    (a, b) => a.metrics.taskAttributedCostUsd.mean - b.metrics.taskAttributedCostUsd.mean,
  )[0];
  const lines = [];
  if (pairedRow) {
    const difference = pairedRow.utilityMinusBaseline;
    lines.push(
      `- At 80% offered load with FIFO, balanced utility minus first-fit p95 was ${fixed(difference.mean)} ms (95% CI ${fixed(difference.lower95)} to ${fixed(difference.upper95)} ms; ${difference.samples} paired seeds). A CI crossing zero is inconclusive.`,
    );
  }
  if (balancedHigh && fastestHigh) {
    const delta = balancedHigh.metrics.responseP95Ms.mean - fastestHigh.metrics.responseP95Ms.mean;
    const lead =
      fastestHigh.scheduler === "utility-balanced"
        ? "Balanced utility was the lowest-p95 policy"
        : `${fastestHigh.scheduler} had lower p95 than balanced utility`;
    lines.push(
      `- At 95% offered load with backfill, ${lead}: ${fixed(fastestHigh.metrics.responseP95Ms.mean)} ms versus ${fixed(balancedHigh.metrics.responseP95Ms.mean)} ms (${fixed(Math.abs(delta))} ms difference). Balanced-utility SLO violation rate was ${percent(balancedHigh.metrics.sloViolationRate.mean)}.`,
    );
  }
  if (balancedHigh && cheapestHigh) {
    lines.push(
      `- At the same 95%/backfill setting, ${cheapestHigh.scheduler} had the lowest task-attributed cost (${money(cheapestHigh.metrics.taskAttributedCostUsd.mean)}); balanced utility was ${money(balancedHigh.metrics.taskAttributedCostUsd.mean)}.`,
    );
  }
  return lines.length
    ? lines.join("\n")
    : "Run `npm run experiments` to generate findings from the required result files.";
}

function resumeBullets(aggregated, paired) {
  const rows = baselineRows(aggregated);
  const schedulerCount = new Set(rows.map((row) => row.scheduler)).size;
  const seedCount = Math.min(...rows.map((row) => row.seeds));
  const loadCount = new Set(rows.map((row) => row.loadTarget)).size;
  const policyCount = new Set(rows.map((row) => row.queuePolicy)).size;
  const pairedRow = paired.find(
    (row) =>
      row.kind === "baseline" &&
      row.loadTarget === 0.8 &&
      row.queuePolicy === "fifo" &&
      row.metric === "responseTimeMs.p95" &&
      row.baseline === "first-fit",
  );
  const highRows = rows.filter((row) => row.loadTarget === 0.95 && row.queuePolicy === "backfill");
  const balanced = highRows.find((row) => row.scheduler === "utility-balanced");
  const best = [...highRows].sort(
    (a, b) => a.metrics.responseP95Ms.mean - b.metrics.responseP95Ms.mean,
  )[0];
  if (!pairedRow || !balanced || !best)
    return "Run `npm run experiments` to generate measured resume bullets.";

  const difference = pairedRow.utilityMinusBaseline;
  const bestP95 = best.metrics.responseP95Ms.mean;
  const balancedP95 = balanced.metrics.responseP95Ms.mean;
  return [
    `- Built a deterministic cloud workload simulator and evaluated ${schedulerCount} scheduling policies across ${seedCount} seeds, ${loadCount} offered-load targets, and ${policyCount} queue policies.`,
    `- At 80% offered load under FIFO, balanced utility changed p95 response by ${fixed(difference.mean)} ms versus first-fit (paired 95% CI ${fixed(difference.lower95)} to ${fixed(difference.upper95)} ms).`,
    `- At 95% offered load with backfill, ${best.scheduler} measured ${fixed(bestP95)} ms p95 versus balanced utility at ${fixed(balancedP95)} ms; reports this high-load baseline win rather than claiming utility always wins.`,
    "",
    "Source fields:",
    `- Bullet 1: [results/aggregated.json](../results/aggregated.json) — distinct baseline scheduler values, seeds, loadTarget, and queuePolicy values.`,
    `- Bullet 2: [results/paired-comparisons.json](../results/paired-comparisons.json) — loadTarget 0.8, FIFO, responseTimeMs.p95, first-fit; utilityMinusBaseline mean and 95% CI fields.`,
    `- Bullet 3: [results/aggregated.json](../results/aggregated.json) — baseline rows at loadTarget 0.95 and backfill; responseP95Ms.mean fields.`,
  ].join("\n");
}

function replaceRegion(content, startMarker, endMarker, replacement, fileName) {
  const start = content.indexOf(startMarker);
  const end = content.indexOf(endMarker);
  if (start < 0 || end < 0 || end < start) {
    throw new Error(`Missing generated-content markers in ${fileName}`);
  }
  return `${content.slice(0, start + startMarker.length)}\n${replacement}\n${content.slice(end)}`;
}

async function updateFile(name, replacements) {
  const filePath = path.join(rootDirectory, name);
  let content = await readFile(filePath, "utf8");
  for (const [start, end, value] of replacements) {
    content = replaceRegion(content, start, end, value, name);
  }
  await writeFile(filePath, await prettier.format(content, { filepath: filePath }));
}

const aggregated = await readJson("aggregated.json");
const paired = await readJson("paired-comparisons.json");
const benchmark = await readJson("benchmark.json", true);
const table = resultTable(aggregated);
const measuredFindings = findings(aggregated, paired);

await updateFile("README.md", [
  ["<!-- GENERATED_RESULTS:START -->", "<!-- GENERATED_RESULTS:END -->", table],
  [
    "<!-- GENERATED_BENCHMARK:START -->",
    "<!-- GENERATED_BENCHMARK:END -->",
    benchmarkTable(benchmark),
  ],
]);
await updateFile("docs/REPORT.md", [
  ["<!-- GENERATED_RESULTS:START -->", "<!-- GENERATED_RESULTS:END -->", table],
]);
await updateFile("docs/design-doc.md", [
  ["<!-- GENERATED_FINDINGS:START -->", "<!-- GENERATED_FINDINGS:END -->", measuredFindings],
]);
const resumePath = path.join(rootDirectory, "docs/resume-bullets.md");
await writeFile(
  resumePath,
  await prettier.format(`${resumeBullets(aggregated, paired)}\n`, { filepath: resumePath }),
);
console.log(
  "Updated README, design findings, course-report table, and resume bullets from result JSON.",
);
