"use client";

import { useEffect, useRef, useState } from "react";
import {
  Activity,
  CirclePause,
  CirclePlay,
  Cpu,
  HardDrive,
  LoaderCircle,
  Play,
  RotateCcw,
} from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { SCHEDULERS } from "../lib/scheduler-catalog";
import type {
  SimulationRequest,
  SimulationResponse,
  TimelinePoint,
  UtilityWeightControls,
  WorkerMessage,
} from "../lib/types";

const VM_COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-6)",
  "var(--chart-7)",
  "var(--chart-8)",
];
const DEFAULT_WEIGHTS: UtilityWeightControls = {
  latency: 0.25,
  cost: 0.25,
  fragmentation: 0.25,
  sloRisk: 0.25,
};

const PRESET_WEIGHTS: Partial<Record<SimulationRequest["scheduler"], UtilityWeightControls>> = {
  "utility-latency-first": { latency: 0.7, cost: 0.1, fragmentation: 0.1, sloRisk: 0.1 },
  "utility-cost-first": { latency: 0.1, cost: 0.7, fragmentation: 0.1, sloRisk: 0.1 },
  "utility-balanced": DEFAULT_WEIGHTS,
};

function formatNumber(value: number, digits = 1): string {
  return Number.isFinite(value)
    ? value.toLocaleString(undefined, { maximumFractionDigits: digits })
    : "—";
}

function chartData(timeline: readonly TimelinePoint[]) {
  return timeline.map((point) => {
    const flattened: Record<string, number> = {
      timeMs: point.timeMs,
      pendingTasks: point.pendingTasks,
    };
    for (const [vmId, load] of Object.entries(point.vmLoads)) {
      flattened[`${vmId}_cpu`] = load.cpuPercent;
      flattened[`${vmId}_ram`] = load.memoryPercent;
    }
    return flattened;
  });
}

export function LiveSimulator() {
  const [scheduler, setScheduler] = useState<SimulationRequest["scheduler"]>("utility-balanced");
  const [seed, setSeed] = useState(20539);
  const [loadTarget, setLoadTarget] = useState(0.8);
  const [queuePolicy, setQueuePolicy] = useState<SimulationRequest["queuePolicy"]>("fifo");
  const [weights, setWeights] = useState<UtilityWeightControls>(DEFAULT_WEIGHTS);
  const [response, setResponse] = useState<SimulationResponse | null>(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [playbackIndex, setPlaybackIndex] = useState(0);
  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);
  const activeTimeline = response?.timeline ?? [];
  const currentPoint = activeTimeline[playbackIndex];
  const selectedScheduler = SCHEDULERS.find((item) => item.id === scheduler);

  useEffect(() => () => workerRef.current?.terminate(), []);

  useEffect(() => {
    if (!playing || activeTimeline.length < 2) return;
    const interval = window.setInterval(
      () => {
        setPlaybackIndex((index) => {
          if (index + 1 >= activeTimeline.length) {
            setPlaying(false);
            return index;
          }
          return index + 1;
        });
      },
      Math.max(60, 500 / speed),
    );
    return () => window.clearInterval(interval);
  }, [activeTimeline.length, playing, speed]);

  function updateWeight(key: keyof UtilityWeightControls, value: number) {
    setWeights((current) => ({ ...current, [key]: value }));
    setScheduler("utility-custom");
  }

  function changeScheduler(nextScheduler: SimulationRequest["scheduler"]) {
    setScheduler(nextScheduler);
    const presetWeights = PRESET_WEIGHTS[nextScheduler];
    if (presetWeights) setWeights(presetWeights);
  }

  function runSimulation() {
    workerRef.current?.terminate();
    setResponse(null);
    setError("");
    setProgress("Starting simulation worker");
    setRunning(true);
    setPlaying(false);
    setPlaybackIndex(0);
    const worker = new Worker(new URL("../workers/simulation.worker.ts", import.meta.url), {
      type: "module",
    });
    workerRef.current = worker;
    const requestId = ++requestIdRef.current;
    worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
      const message = event.data;
      const messageRequestId =
        message.type === "result" ? message.response.requestId : message.requestId;
      if (messageRequestId !== requestId) return;
      if (message.type === "progress") {
        setProgress(message.message);
      } else if (message.type === "result") {
        setResponse(message.response);
        setRunning(false);
        setProgress("");
        worker.terminate();
      } else {
        setError(message.message);
        setRunning(false);
        setProgress("");
        worker.terminate();
      }
    };
    worker.onerror = () => {
      setError("The simulation worker stopped unexpectedly. Retry the run or choose another seed.");
      setRunning(false);
      setProgress("");
      worker.terminate();
    };
    worker.postMessage({
      requestId,
      seed,
      loadTarget,
      queuePolicy,
      scheduler,
      weights,
    } satisfies SimulationRequest);
  }

  const vmIds = response?.fleet.map((vm, index) => `vm-${index}-${vm.id}`) ?? [];
  const playbackRows = chartData(activeTimeline);
  const currentLoads = currentPoint?.vmLoads ?? {};

  return (
    <div className="page-grid">
      <aside className="control-rail" aria-label="Simulation controls">
        <div className="section-kicker">Run setup</div>
        <label className="field-label" htmlFor="scheduler-select">
          Scheduler
        </label>
        <select
          id="scheduler-select"
          value={scheduler}
          onChange={(event) => changeScheduler(event.target.value as typeof scheduler)}
        >
          {SCHEDULERS.map((item) => (
            <option value={item.id} key={item.id}>
              {item.label}
            </option>
          ))}
        </select>

        <div className="field-row">
          <div>
            <label className="field-label" htmlFor="seed-input">
              Seed
            </label>
            <input
              id="seed-input"
              type="number"
              value={seed}
              onChange={(event) => setSeed(Number(event.target.value))}
            />
          </div>
          <div>
            <label className="field-label" htmlFor="load-select">
              Offered load
            </label>
            <select
              id="load-select"
              value={loadTarget}
              onChange={(event) => setLoadTarget(Number(event.target.value))}
            >
              <option value={0.5}>50%</option>
              <option value={0.8}>80%</option>
              <option value={0.95}>95%</option>
            </select>
          </div>
        </div>

        <label className="field-label" htmlFor="queue-select">
          Pending queue policy
        </label>
        <select
          id="queue-select"
          value={queuePolicy}
          onChange={(event) => setQueuePolicy(event.target.value as typeof queuePolicy)}
        >
          <option value="fifo">FIFO</option>
          <option value="backfill">Backfill</option>
        </select>

        {selectedScheduler?.utility && (
          <fieldset className="weight-controls">
            <legend>Utility weights</legend>
            {(
              [
                ["latency", "Latency", "w1"],
                ["cost", "Cost", "w2"],
                ["fragmentation", "Fragmentation", "w3"],
                ["sloRisk", "SLO risk", "w4"],
              ] as const
            ).map(([key, label, short]) => (
              <div className="range-field" key={key}>
                <label htmlFor={`weight-${key}`}>
                  <span>
                    {short} · {label}
                  </span>
                  <output htmlFor={`weight-${key}`}>{weights[key].toFixed(2)}</output>
                </label>
                <input
                  id={`weight-${key}`}
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={weights[key]}
                  onChange={(event) => updateWeight(key, Number(event.target.value))}
                />
              </div>
            ))}
            <p className="hint-text">Weights are normalized by the scheduler before scoring.</p>
          </fieldset>
        )}

        <button
          className="primary-button run-button"
          type="button"
          onClick={runSimulation}
          disabled={running || !Number.isSafeInteger(seed)}
        >
          {running ? (
            <LoaderCircle className="spin-icon" size={17} aria-hidden="true" />
          ) : (
            <Play size={17} aria-hidden="true" />
          )}
          {running ? "Running" : "Run simulation"}
        </button>
        {running && (
          <div className="worker-progress" role="status" aria-live="polite">
            <span className="progress-track" />
            <span>{progress || "Simulation worker is running"}</span>
          </div>
        )}
        {error && (
          <p className="error-message" role="alert">
            {error}
          </p>
        )}
        {response && (
          <p className="success-message" role="status">
            Seed {seed} · {response.tasks.length.toLocaleString()} generated tasks · {queuePolicy}
          </p>
        )}
      </aside>

      <section className="simulation-workspace" aria-label="Simulation playback and results">
        <div className="workspace-heading">
          <div>
            <div className="section-kicker">Discrete-event playback</div>
            <h2>Fleet activity</h2>
          </div>
          {response && (
            <div className="playback-controls" aria-label="Playback controls">
              <button
                className="icon-button"
                type="button"
                onClick={() => setPlaying((value) => !value)}
                aria-label={playing ? "Pause playback" : "Play playback"}
                title={playing ? "Pause playback" : "Play playback"}
              >
                {playing ? <CirclePause size={21} /> : <CirclePlay size={21} />}
              </button>
              <button
                className="icon-button"
                type="button"
                onClick={() => {
                  setPlaying(false);
                  setPlaybackIndex(0);
                }}
                aria-label="Reset playback"
                title="Reset playback"
              >
                <RotateCcw size={17} />
              </button>
              <label htmlFor="playback-speed">Speed</label>
              <select
                id="playback-speed"
                value={speed}
                onChange={(event) => setSpeed(Number(event.target.value))}
              >
                <option value={0.5}>0.5×</option>
                <option value={1}>1×</option>
                <option value={2}>2×</option>
                <option value={4}>4×</option>
              </select>
            </div>
          )}
        </div>

        {!response && !running && !error && (
          <div className="empty-state">
            <Activity size={25} />
            <strong>Ready to simulate</strong>
            <span>Choose a scheduler and run a seeded workload.</span>
          </div>
        )}
        {running && !response && (
          <div className="loading-panel" role="status">
            <LoaderCircle className="spin-icon" size={22} />
            <span>{progress || "Simulation is running in a Web Worker"}</span>
            <span className="hint-text">
              The page remains responsive while events are processed.
            </span>
          </div>
        )}

        {response && (
          <>
            <div className="playback-status">
              <span>Simulation time</span>
              <strong>{formatNumber(currentPoint?.timeMs ?? 0, 0)} ms</strong>
              <span className="status-divider" />
              <span>Pending tasks</span>
              <strong>{currentPoint?.pendingTasks ?? 0}</strong>
              <span className="playback-scrubber">
                <input
                  aria-label="Playback position"
                  type="range"
                  min="0"
                  max={Math.max(0, activeTimeline.length - 1)}
                  value={playbackIndex}
                  onChange={(event) => {
                    setPlaying(false);
                    setPlaybackIndex(Number(event.target.value));
                  }}
                />
              </span>
            </div>
            <div className="vm-load-grid">
              {response.fleet.map((vm, index) => {
                const vmId = vmIds[index] ?? "";
                const load = currentLoads[vmId] ?? { cpuPercent: 0, memoryPercent: 0 };
                return (
                  <article className="vm-load-row" key={vmId}>
                    <div className="vm-title">
                      <span
                        className="vm-dot"
                        style={{ backgroundColor: VM_COLORS[index % VM_COLORS.length] }}
                      />
                      <strong>{vm.id}</strong>
                      <small>
                        {vm.cpuCores} vCPU · {vm.memoryMiB.toLocaleString()} MiB
                      </small>
                    </div>
                    <div className="load-meter">
                      <span className="meter-icon">
                        <Cpu size={14} />
                      </span>
                      <div
                        className="meter-track"
                        role="meter"
                        aria-label={`${vm.id} CPU utilization`}
                        aria-valuenow={Math.round(load.cpuPercent)}
                        aria-valuemin={0}
                        aria-valuemax={100}
                      >
                        <span
                          style={{
                            width: `${load.cpuPercent}%`,
                            backgroundColor: VM_COLORS[index % VM_COLORS.length],
                          }}
                        />
                      </div>
                      <output>{Math.round(load.cpuPercent)}%</output>
                    </div>
                    <div className="load-meter">
                      <span className="meter-icon">
                        <HardDrive size={14} />
                      </span>
                      <div
                        className="meter-track memory-meter"
                        role="meter"
                        aria-label={`${vm.id} memory utilization`}
                        aria-valuenow={Math.round(load.memoryPercent)}
                        aria-valuemin={0}
                        aria-valuemax={100}
                      >
                        <span
                          style={{
                            width: `${load.memoryPercent}%`,
                            backgroundColor: VM_COLORS[index % VM_COLORS.length],
                          }}
                        />
                      </div>
                      <output>{Math.round(load.memoryPercent)}%</output>
                    </div>
                  </article>
                );
              })}
            </div>

            <div className="chart-section">
              <div className="chart-title-row">
                <div>
                  <h3>Resource use over time</h3>
                  <p>Solid: CPU · dashed: RAM</p>
                </div>
                <span className="mono-value">{activeTimeline.length} samples</span>
              </div>
              <div className="chart-frame large-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={playbackRows}
                    margin={{ top: 10, right: 12, bottom: 4, left: 0 }}
                  >
                    <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                    <XAxis
                      dataKey="timeMs"
                      type="number"
                      domain={[0, "dataMax"]}
                      tickFormatter={(value: number) => `${Math.round(value / 1000)}s`}
                      tick={{ fill: "var(--muted)", fontSize: 11 }}
                    />
                    <YAxis
                      domain={[0, 100]}
                      tickFormatter={(value: number) => `${value}%`}
                      tick={{ fill: "var(--muted)", fontSize: 11 }}
                      width={44}
                    />
                    <Tooltip
                      labelFormatter={(value) => `${formatNumber(Number(value), 0)} ms`}
                      formatter={(value) => [`${formatNumber(Number(value), 1)}%`]}
                      contentStyle={{
                        background: "var(--surface)",
                        border: "1px solid var(--line)",
                        borderRadius: 5,
                        color: "var(--ink)",
                      }}
                    />
                    {vmIds.map((vmId, index) => (
                      <Line
                        key={`${vmId}-cpu`}
                        dataKey={`${vmId}_cpu`}
                        name={`${vmId} CPU`}
                        stroke={VM_COLORS[index % VM_COLORS.length] ?? "var(--chart-1)"}
                        strokeWidth={2}
                        dot={false}
                        isAnimationActive={false}
                      />
                    ))}
                    {vmIds.map((vmId, index) => (
                      <Line
                        key={`${vmId}-ram`}
                        dataKey={`${vmId}_ram`}
                        name={`${vmId} RAM`}
                        stroke={VM_COLORS[index % VM_COLORS.length] ?? "var(--chart-1)"}
                        strokeWidth={1.4}
                        strokeDasharray="5 4"
                        dot={false}
                        isAnimationActive={false}
                      />
                    ))}
                    {currentPoint && (
                      <ReferenceLine
                        x={currentPoint.timeMs}
                        stroke="var(--ink)"
                        strokeDasharray="3 4"
                      />
                    )}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="chart-section queue-chart-section">
              <div className="chart-title-row">
                <div>
                  <h3>Pending queue</h3>
                  <p>Tasks arrived but not yet started</p>
                </div>
                <span className="queue-total">
                  {response.result.unschedulableTaskIds.length} unschedulable
                </span>
              </div>
              <div className="chart-frame queue-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={playbackRows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                    <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                    <XAxis
                      dataKey="timeMs"
                      type="number"
                      domain={[0, "dataMax"]}
                      tickFormatter={(value: number) => `${Math.round(value / 1000)}s`}
                      tick={{ fill: "var(--muted)", fontSize: 11 }}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fill: "var(--muted)", fontSize: 11 }}
                      width={38}
                    />
                    <Tooltip
                      labelFormatter={(value) => `${formatNumber(Number(value), 0)} ms`}
                      contentStyle={{
                        background: "var(--surface)",
                        border: "1px solid var(--line)",
                        borderRadius: 5,
                        color: "var(--ink)",
                      }}
                    />
                    <Line
                      dataKey="pendingTasks"
                      name="Pending tasks"
                      stroke="var(--secondary)"
                      strokeWidth={2}
                      dot={false}
                      isAnimationActive={false}
                    />
                    {currentPoint && (
                      <ReferenceLine
                        x={currentPoint.timeMs}
                        stroke="var(--ink)"
                        strokeDasharray="3 4"
                      />
                    )}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="summary-heading">
              <div className="section-kicker">Run summary</div>
              <span className="mono-value">{selectedScheduler?.label}</span>
            </div>
            <div className="summary-grid">
              <SummaryMetric
                label="Response p50"
                value={`${formatNumber(response.metrics.responseTimeMs.p50)} ms`}
                accent="green"
              />
              <SummaryMetric
                label="Response p95"
                value={`${formatNumber(response.metrics.responseTimeMs.p95)} ms`}
                accent="orange"
              />
              <SummaryMetric
                label="Response p99"
                value={`${formatNumber(response.metrics.responseTimeMs.p99)} ms`}
                accent="blue"
              />
              <SummaryMetric
                label="Task cost"
                value={`$${response.metrics.taskAttributedCostUsd.toFixed(4)}`}
                accent="rose"
              />
              <SummaryMetric
                label="SLO violations"
                value={`${(response.metrics.sloViolationRate * 100).toFixed(1)}%`}
                accent="olive"
              />
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function SummaryMetric({ label, value, accent }: { label: string; value: string; accent: string }) {
  return (
    <article className={`summary-metric accent-${accent}`}>
      <span>{label}</span>
      <strong>{value}</strong>
    </article>
  );
}
