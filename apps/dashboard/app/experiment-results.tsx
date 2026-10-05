"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertCircle, RefreshCw } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ErrorBar,
  Line,
  LineChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { AggregatedRow, ExperimentData, PairedComparison, ParetoPoint } from "../lib/types";

const COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-6)",
  "var(--chart-7)",
  "var(--chart-8)",
  "var(--chart-9)",
  "var(--chart-10)",
];
const LOADS = [0.5, 0.8, 0.95];
const PAIRED_METRICS = [
  { id: "responseTimeMs.p95", label: "p95 response" },
  { id: "taskAttributedCostUsd", label: "Task-attributed cost" },
  { id: "sloViolationRate", label: "SLO violation rate" },
] as const;

function estimate(row: AggregatedRow, key: string) {
  return row.metrics[key] ?? { mean: 0, lower95: 0, upper95: 0 };
}

function interval(mean: number, lower: number, upper: number): [number, number] {
  return [Math.max(0, mean - lower), Math.max(0, upper - mean)];
}

function ResultChart({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`chart-frame results-chart ${className}`}>
      <ResponsiveContainer width="100%" height="100%">
        {children}
      </ResponsiveContainer>
    </div>
  );
}

export function ExperimentResults() {
  const [data, setData] = useState<ExperimentData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [loadTarget, setLoadTarget] = useState(0.8);
  const [queuePolicy, setQueuePolicy] = useState<"fifo" | "backfill">("fifo");
  const [comparisonScheduler, setComparisonScheduler] = useState("utility-balanced");
  const [pairedLoad, setPairedLoad] = useState(0.8);
  const [pairedQueue, setPairedQueue] = useState<"fifo" | "backfill">("fifo");
  const [pairedMetric, setPairedMetric] =
    useState<(typeof PAIRED_METRICS)[number]["id"]>("responseTimeMs.p95");

  useEffect(() => {
    const controller = new AbortController();
    async function loadResults() {
      setLoading(true);
      setError("");
      try {
        const [aggregatedResponse, pairedResponse, paretoResponse] = await Promise.all([
          fetch("/data/aggregated.json", { signal: controller.signal }),
          fetch("/data/paired-comparisons.json", { signal: controller.signal }),
          fetch("/data/pareto.json", { signal: controller.signal }),
        ]);
        if (
          ![aggregatedResponse, pairedResponse, paretoResponse].every((response) => response.ok)
        ) {
          throw new Error(
            "Experiment result files are unavailable. Run npm run experiments, then restart the dashboard.",
          );
        }
        const [aggregated, paired, pareto] = await Promise.all([
          aggregatedResponse.json() as Promise<AggregatedRow[]>,
          pairedResponse.json() as Promise<PairedComparison[]>,
          paretoResponse.json() as Promise<ParetoPoint[]>,
        ]);
        if (!Array.isArray(aggregated) || !Array.isArray(paired) || !Array.isArray(pareto)) {
          throw new Error("Experiment result data has an unexpected format.");
        }
        setData({ aggregated, paired, pareto });
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setError(cause instanceof Error ? cause.message : "Could not load experiment results.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void loadResults();
    return () => controller.abort();
  }, []);

  const baselines = useMemo(
    () =>
      (data?.aggregated ?? [])
        .filter(
          (row) =>
            row.kind === "baseline" &&
            row.scenario === "base" &&
            row.loadTarget === loadTarget &&
            row.queuePolicy === queuePolicy,
        )
        .sort((left, right) => left.scheduler.localeCompare(right.scheduler)),
    [data, loadTarget, queuePolicy],
  );
  const schedulerOptions = useMemo(
    () =>
      [
        ...new Set(
          (data?.aggregated ?? [])
            .filter((row) => row.kind === "baseline" && row.scenario === "base")
            .map((row) => row.scheduler),
        ),
      ].sort(),
    [data],
  );
  const p95Data = baselines.map((row, index) => {
    const p95 = estimate(row, "responseP95Ms");
    return {
      scheduler: row.scheduler,
      mean: p95.mean,
      ci: interval(p95.mean, p95.lower95, p95.upper95),
      color: COLORS[index % COLORS.length],
    };
  });
  const costData = baselines.map((row, index) => ({
    scheduler: row.scheduler,
    cost: estimate(row, "taskAttributedCostUsd").mean,
    color: COLORS[index % COLORS.length],
  }));
  const paretoData = (data?.pareto ?? []).filter((point) => point.queuePolicy === queuePolicy);
  const queueComparison = LOADS.map((load) => {
    const find = (policy: "fifo" | "backfill") =>
      (data?.aggregated ?? []).find(
        (row) =>
          row.kind === "baseline" &&
          row.scenario === "base" &&
          row.loadTarget === load &&
          row.queuePolicy === policy &&
          row.scheduler === comparisonScheduler,
      );
    return {
      load: `${Math.round(load * 100)}%`,
      fifo: find("fifo") ? estimate(find("fifo")!, "responseP95Ms").mean : null,
      backfill: find("backfill") ? estimate(find("backfill")!, "responseP95Ms").mean : null,
    };
  });
  const pairedRows = (data?.paired ?? [])
    .filter(
      (row) =>
        row.kind === "baseline" &&
        row.metric === pairedMetric &&
        row.loadTarget === pairedLoad &&
        row.queuePolicy === pairedQueue,
    )
    .sort((left, right) => left.baseline.localeCompare(right.baseline));

  return (
    <section className="results-page" aria-label="Experiment results">
      <div className="results-heading">
        <div>
          <div className="section-kicker">Measured experiment output</div>
          <h2>Strategy comparison</h2>
        </div>
        <div className="result-filters">
          <label htmlFor="results-load">Load</label>
          <select
            id="results-load"
            value={loadTarget}
            onChange={(event) => setLoadTarget(Number(event.target.value))}
          >
            {LOADS.map((load) => (
              <option value={load} key={load}>
                {Math.round(load * 100)}%
              </option>
            ))}
          </select>
          <label htmlFor="results-queue">Queue</label>
          <select
            id="results-queue"
            value={queuePolicy}
            onChange={(event) => setQueuePolicy(event.target.value as typeof queuePolicy)}
          >
            <option value="fifo">FIFO</option>
            <option value="backfill">Backfill</option>
          </select>
        </div>
      </div>

      {loading && (
        <div className="results-state" role="status">
          <RefreshCw className="spin-icon" size={20} />
          Loading experiment files
        </div>
      )}
      {error && (
        <div className="results-state error-state" role="alert">
          <AlertCircle size={20} />
          <span>{error}</span>
        </div>
      )}
      {!loading && !error && data && baselines.length === 0 && (
        <div className="results-state">No baseline rows match this load and queue selection.</div>
      )}

      {!loading && !error && data && baselines.length > 0 && (
        <>
          <div className="results-chart-grid">
            <article className="chart-panel">
              <div className="chart-title-row">
                <div>
                  <h3>p95 response by scheduler</h3>
                  <p>Mean across seeds · whiskers show 95% CI</p>
                </div>
                <span className="chart-unit">milliseconds</span>
              </div>
              <ResultChart className="tall-results-chart">
                <BarChart data={p95Data} margin={{ top: 18, right: 24, bottom: 66, left: 4 }}>
                  <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                  <XAxis
                    dataKey="scheduler"
                    interval={0}
                    angle={-32}
                    textAnchor="end"
                    height={78}
                    tick={{ fill: "var(--muted)", fontSize: 10 }}
                  />
                  <YAxis tick={{ fill: "var(--muted)", fontSize: 11 }} />
                  <Tooltip
                    formatter={(value) => [`${Number(value).toFixed(1)} ms`, "Mean p95"]}
                    contentStyle={{
                      background: "var(--surface)",
                      border: "1px solid var(--line)",
                      borderRadius: 5,
                    }}
                  />
                  <Bar
                    dataKey="mean"
                    name="Mean p95"
                    fill="var(--chart-1)"
                    radius={[3, 3, 0, 0]}
                    isAnimationActive={false}
                  >
                    <ErrorBar
                      dataKey="ci"
                      direction="y"
                      width={5}
                      stroke="var(--ink)"
                      strokeWidth={1.2}
                    />
                  </Bar>
                </BarChart>
              </ResultChart>
            </article>
            <article className="chart-panel">
              <div className="chart-title-row">
                <div>
                  <h3>Task-attributed cost</h3>
                  <p>Mean run cost across the same seeds</p>
                </div>
                <span className="chart-unit">USD</span>
              </div>
              <ResultChart className="tall-results-chart">
                <BarChart data={costData} margin={{ top: 18, right: 14, bottom: 66, left: 4 }}>
                  <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                  <XAxis
                    dataKey="scheduler"
                    interval={0}
                    angle={-32}
                    textAnchor="end"
                    height={78}
                    tick={{ fill: "var(--muted)", fontSize: 10 }}
                  />
                  <YAxis
                    tickFormatter={(value: number) => `$${value.toFixed(3)}`}
                    tick={{ fill: "var(--muted)", fontSize: 11 }}
                  />
                  <Tooltip
                    formatter={(value) => [`$${Number(value).toFixed(6)}`, "Task cost"]}
                    contentStyle={{
                      background: "var(--surface)",
                      border: "1px solid var(--line)",
                      borderRadius: 5,
                    }}
                  />
                  <Bar
                    dataKey="cost"
                    name="Task-attributed cost"
                    fill="var(--chart-2)"
                    radius={[3, 3, 0, 0]}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResultChart>
            </article>
            <article className="chart-panel">
              <div className="chart-title-row">
                <div>
                  <h3>Cost vs p95 response</h3>
                  <p>Weight sweep · frontier points highlighted</p>
                </div>
                <span className="chart-unit">{queuePolicy}</span>
              </div>
              {paretoData.length === 0 ? (
                <div className="chart-empty">
                  No measured weight-sweep points for this queue policy.
                </div>
              ) : (
                <ResultChart>
                  <ScatterChart margin={{ top: 12, right: 18, bottom: 10, left: 10 }}>
                    <CartesianGrid stroke="var(--chart-grid)" />
                    <XAxis
                      type="number"
                      dataKey="cost"
                      name="Task cost"
                      tickFormatter={(value: number) => `$${value.toFixed(3)}`}
                      tick={{ fill: "var(--muted)", fontSize: 11 }}
                    />
                    <YAxis
                      type="number"
                      dataKey="p95"
                      name="p95 response"
                      tickFormatter={(value: number) => `${Math.round(value)} ms`}
                      tick={{ fill: "var(--muted)", fontSize: 11 }}
                    />
                    <Tooltip
                      cursor={{ strokeDasharray: "3 3" }}
                      formatter={(value, name) => [
                        name === "Task cost"
                          ? `$${Number(value).toFixed(6)}`
                          : `${Number(value).toFixed(1)} ms`,
                        name,
                      ]}
                      labelFormatter={(_, payload) =>
                        payload?.[0]?.payload?.weights ?? "Weight sweep"
                      }
                      contentStyle={{
                        background: "var(--surface)",
                        border: "1px solid var(--line)",
                        borderRadius: 5,
                      }}
                    />
                    <Scatter
                      data={paretoData
                        .filter((point) => !point.paretoOptimal)
                        .map((point) => ({
                          ...point,
                          cost: point.taskAttributedCostUsd.mean,
                          p95: point.p95ResponseTimeMs.mean,
                        }))}
                      fill="var(--muted)"
                      name="Dominated"
                    />
                    <Scatter
                      data={paretoData
                        .filter((point) => point.paretoOptimal)
                        .map((point) => ({
                          ...point,
                          cost: point.taskAttributedCostUsd.mean,
                          p95: point.p95ResponseTimeMs.mean,
                        }))}
                      fill="var(--primary)"
                      name="Pareto frontier"
                    />
                  </ScatterChart>
                </ResultChart>
              )}
            </article>
            <article className="chart-panel">
              <div className="chart-title-row queue-comparison-title">
                <div>
                  <h3>FIFO vs backfill</h3>
                  <p>p95 response by offered-load level</p>
                </div>
                <label htmlFor="queue-comparison-scheduler">
                  Strategy{" "}
                  <select
                    id="queue-comparison-scheduler"
                    value={comparisonScheduler}
                    onChange={(event) => setComparisonScheduler(event.target.value)}
                  >
                    {schedulerOptions.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <ResultChart>
                <LineChart
                  data={queueComparison}
                  margin={{ top: 14, right: 16, bottom: 6, left: 4 }}
                >
                  <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                  <XAxis dataKey="load" tick={{ fill: "var(--muted)", fontSize: 11 }} />
                  <YAxis
                    tickFormatter={(value: number) => `${Math.round(value)} ms`}
                    tick={{ fill: "var(--muted)", fontSize: 11 }}
                  />
                  <Tooltip
                    formatter={(value, name) => [`${Number(value).toFixed(1)} ms`, name]}
                    contentStyle={{
                      background: "var(--surface)",
                      border: "1px solid var(--line)",
                      borderRadius: 5,
                    }}
                  />
                  <Line
                    dataKey="fifo"
                    name="FIFO"
                    stroke="var(--chart-1)"
                    strokeWidth={2.5}
                    activeDot={{ r: 5 }}
                    connectNulls
                    isAnimationActive={false}
                  />
                  <Line
                    dataKey="backfill"
                    name="Backfill"
                    stroke="var(--chart-2)"
                    strokeWidth={2.5}
                    activeDot={{ r: 5 }}
                    connectNulls
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResultChart>
            </article>
          </div>

          <section className="paired-section">
            <div className="paired-heading">
              <div>
                <div className="section-kicker">Paired by seed</div>
                <h3>Utility-balanced vs baseline</h3>
                <p>
                  {PAIRED_METRICS.find((metric) => metric.id === pairedMetric)?.label}; negative
                  favors utility.
                </p>
              </div>
              <div className="result-filters">
                <label htmlFor="paired-metric">Metric</label>
                <select
                  id="paired-metric"
                  value={pairedMetric}
                  onChange={(event) => setPairedMetric(event.target.value as typeof pairedMetric)}
                >
                  {PAIRED_METRICS.map((metric) => (
                    <option value={metric.id} key={metric.id}>
                      {metric.label}
                    </option>
                  ))}
                </select>
                <label htmlFor="paired-load">Load</label>
                <select
                  id="paired-load"
                  value={pairedLoad}
                  onChange={(event) => setPairedLoad(Number(event.target.value))}
                >
                  {LOADS.map((load) => (
                    <option value={load} key={load}>
                      {Math.round(load * 100)}%
                    </option>
                  ))}
                </select>
                <label htmlFor="paired-queue">Queue</label>
                <select
                  id="paired-queue"
                  value={pairedQueue}
                  onChange={(event) => setPairedQueue(event.target.value as typeof pairedQueue)}
                >
                  <option value="fifo">FIFO</option>
                  <option value="backfill">Backfill</option>
                </select>
              </div>
            </div>
            {pairedRows.length === 0 ? (
              <div className="chart-empty">No paired comparisons match this selection.</div>
            ) : (
              <div className="table-scroll">
                <table className="paired-table">
                  <thead>
                    <tr>
                      <th scope="col">Baseline</th>
                      <th scope="col">Utility − baseline</th>
                      <th scope="col">95% CI</th>
                      <th scope="col">Cohen’s dz</th>
                      <th scope="col">p (approx.)</th>
                      <th scope="col">Interpretation</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pairedRows.map((row: PairedComparison) => {
                      const difference = row.utilityMinusBaseline;
                      const inconclusive = difference.lower95 <= 0 && difference.upper95 >= 0;
                      const selectedMetricLabel =
                        PAIRED_METRICS.find((metric) => metric.id === pairedMetric)?.label ??
                        "metric";
                      return (
                        <tr key={`${row.baseline}-${row.queuePolicy}-${row.loadTarget}`}>
                          <th scope="row">{row.baseline}</th>
                          <td className="mono-value">
                            {formatPairedValue(pairedMetric, difference.mean)}
                          </td>
                          <td className="mono-value">
                            [{formatPairedValue(pairedMetric, difference.lower95)},{" "}
                            {formatPairedValue(pairedMetric, difference.upper95)}]
                          </td>
                          <td className="mono-value">{difference.effectSizeCohensDz.toFixed(2)}</td>
                          <td className="mono-value">
                            {difference.pValueApprox < 0.0001
                              ? "<0.0001"
                              : difference.pValueApprox.toFixed(4)}
                          </td>
                          <td>
                            <span
                              className={`interpretation ${inconclusive ? "neutral" : difference.upper95 < 0 ? "favorable" : "unfavorable"}`}
                            >
                              {inconclusive
                                ? "Inconclusive"
                                : difference.upper95 < 0
                                  ? `Utility lower ${selectedMetricLabel}`
                                  : `Baseline lower ${selectedMetricLabel}`}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <p className="results-footnote">
            Intervals are across the generated seeds. Paired p-values use the harness’s documented
            normal approximation; treat them as exploratory.
          </p>
        </>
      )}
    </section>
  );
}

function formatPairedValue(metric: (typeof PAIRED_METRICS)[number]["id"], value: number): string {
  if (metric === "responseTimeMs.p95") return `${value.toFixed(1)} ms`;
  if (metric === "taskAttributedCostUsd") return `$${value.toFixed(6)}`;
  return `${(value * 100).toFixed(2)} pp`;
}
