"use client";

import { useState, type FormEvent } from "react";
import { Activity, CheckCircle2, Cpu, HardDrive, Server, XCircle } from "lucide-react";
import {
  allocateWorkload,
  createVirtualMachines,
  type AllocationRecord,
  type VirtualMachine,
} from "../lib/allocator";
import "./ca-dashboard.css";

const initialVirtualMachines = createVirtualMachines();

function ResourceMeter({
  label,
  used,
  capacity,
}: {
  label: string;
  used: number;
  capacity: number;
}) {
  const percentage = Math.min(100, (used / capacity) * 100);
  return (
    <div className="resource-meter">
      <div className="resource-meter-label">
        <span>{label}</span>
        <span>
          {used} / {capacity} {label === "CPU" ? "cores" : "GB"}
        </span>
      </div>
      <div
        className="meter-track"
        role="progressbar"
        aria-label={`${label} usage`}
        aria-valuemin={0}
        aria-valuemax={capacity}
        aria-valuenow={used}
      >
        <span style={{ width: `${percentage}%` }} />
      </div>
      <div className="resource-available">
        Available: {capacity - used} {label === "CPU" ? "cores" : "GB"}
      </div>
    </div>
  );
}

function getStatus(vm: VirtualMachine): "Available" | "Partially used" | "Full" {
  if (vm.usedCpuCores === 0 && vm.usedMemoryGiB === 0) return "Available";
  if (vm.usedCpuCores === vm.cpuCapacityCores || vm.usedMemoryGiB === vm.memoryCapacityGiB) {
    return "Full";
  }
  return "Partially used";
}

export default function DashboardPage() {
  const [virtualMachines, setVirtualMachines] = useState<VirtualMachine[]>(initialVirtualMachines);
  const [history, setHistory] = useState<AllocationRecord[]>([]);
  const [workloadName, setWorkloadName] = useState("");
  const [requiredCpuCores, setRequiredCpuCores] = useState(1);
  const [requiredMemoryGiB, setRequiredMemoryGiB] = useState(1);
  const [latestDecision, setLatestDecision] = useState<AllocationRecord | null>(null);

  const totalCpuAvailable = virtualMachines.reduce(
    (total, vm) => total + vm.cpuCapacityCores - vm.usedCpuCores,
    0,
  );
  const totalMemoryAvailable = virtualMachines.reduce(
    (total, vm) => total + vm.memoryCapacityGiB - vm.usedMemoryGiB,
    0,
  );
  const allocatedCount = history.filter((entry) => entry.status === "Allocated").length;

  function handleAllocate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = allocateWorkload(virtualMachines, {
      name: workloadName,
      cpuCores: requiredCpuCores,
      memoryGiB: requiredMemoryGiB,
    });

    setVirtualMachines(result.virtualMachines);
    setLatestDecision(result.record);
    setHistory((previous) => [result.record, ...previous]);
    setWorkloadName("");
  }

  return (
    <main className="ca-dashboard">
      <header className="ca-header">
        <a className="ca-brand" href="#overview" aria-label="Cloud Workload Allocator home">
          <span className="ca-brand-icon">
            <Activity size={21} />
          </span>
          <span>
            <strong>Cloud Workload Allocator</strong>
            <small>AI AGENT · CA DEMO</small>
          </span>
        </a>
        <span className="agent-indicator">
          <i />
          Agent ready
        </span>
      </header>

      <section className="ca-intro" id="overview">
        <p className="eyebrow">VIRTUAL MACHINE RESOURCE MANAGER</p>
        <h1>Workload Allocation Dashboard</h1>
        <p className="intro-copy">
          Add a workload and let the agent choose the VM that fits it with the least leftover
          capacity.
        </p>
      </section>

      <section className="overview-grid" aria-label="Cloud overview">
        <article className="overview-card">
          <span className="overview-icon">
            <Server size={18} />
          </span>
          <div>
            <span>Total virtual machines</span>
            <strong>{virtualMachines.length}</strong>
          </div>
        </article>
        <article className="overview-card">
          <span className="overview-icon">
            <CheckCircle2 size={18} />
          </span>
          <div>
            <span>Workloads allocated</span>
            <strong>{allocatedCount}</strong>
          </div>
        </article>
        <article className="overview-card">
          <span className="overview-icon">
            <Cpu size={18} />
          </span>
          <div>
            <span>Available CPU</span>
            <strong>
              {totalCpuAvailable} <small>cores</small>
            </strong>
          </div>
        </article>
        <article className="overview-card">
          <span className="overview-icon">
            <HardDrive size={18} />
          </span>
          <div>
            <span>Available RAM</span>
            <strong>
              {totalMemoryAvailable} <small>GB</small>
            </strong>
          </div>
        </article>
      </section>

      <div className="dashboard-columns">
        <section className="panel vm-panel" aria-labelledby="vm-heading">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">CURRENT FLEET</p>
              <h2 id="vm-heading">Virtual machines</h2>
            </div>
            <span className="count-badge">{virtualMachines.length} VMs</span>
          </div>
          <div className="vm-grid">
            {virtualMachines.map((vm) => (
              <article className="vm-card" key={vm.id}>
                <div className="vm-card-heading">
                  <span className="vm-card-icon">
                    <Server size={18} />
                  </span>
                  <div>
                    <h3>{vm.name}</h3>
                    <span className={`vm-status ${getStatus(vm).toLowerCase().replace(" ", "-")}`}>
                      <i />
                      {getStatus(vm)}
                    </span>
                  </div>
                </div>
                <ResourceMeter label="CPU" used={vm.usedCpuCores} capacity={vm.cpuCapacityCores} />
                <ResourceMeter
                  label="RAM"
                  used={vm.usedMemoryGiB}
                  capacity={vm.memoryCapacityGiB}
                />
              </article>
            ))}
          </div>
        </section>

        <section className="panel allocation-panel" aria-labelledby="workload-heading">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">NEW REQUEST</p>
              <h2 id="workload-heading">Create a workload</h2>
            </div>
          </div>
          <form className="workload-form" onSubmit={handleAllocate}>
            <label>
              Workload name
              <input
                type="text"
                value={workloadName}
                onChange={(event) => setWorkloadName(event.target.value)}
                placeholder="e.g. Image processing"
                required
              />
            </label>
            <div className="form-resource-row">
              <label>
                Required CPU (cores)
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={requiredCpuCores}
                  onChange={(event) => setRequiredCpuCores(Number(event.target.value))}
                  required
                />
              </label>
              <label>
                Required RAM (GB)
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={requiredMemoryGiB}
                  onChange={(event) => setRequiredMemoryGiB(Number(event.target.value))}
                  required
                />
              </label>
            </div>
            <button type="submit" className="allocate-button">
              Allocate Workload
            </button>
          </form>

          <div className="algorithm-note">
            <strong>How the agent decides</strong>
            <p>
              It filters out VMs without enough free CPU or RAM, then picks the suitable VM with the
              smallest remaining resource percentage.
            </p>
          </div>

          {latestDecision && (
            <div
              className={`decision-card ${latestDecision.status === "Allocated" ? "decision-success" : "decision-failure"}`}
              role="status"
              aria-live="polite"
            >
              <div className="decision-title">
                {latestDecision.status === "Allocated" ? (
                  <CheckCircle2 size={19} />
                ) : (
                  <XCircle size={19} />
                )}
                <strong>
                  {latestDecision.status}: {latestDecision.workloadName}
                </strong>
              </div>
              <p>
                <b>Selected VM:</b> {latestDecision.vmName}
              </p>
              <p>
                <b>Resources:</b> {latestDecision.cpuCores} CPU cores · {latestDecision.memoryGiB}{" "}
                GB RAM
              </p>
              <p className="decision-explanation">{latestDecision.explanation}</p>
            </div>
          )}
        </section>
      </div>

      <section className="panel history-panel" aria-labelledby="history-heading">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">RECENT ACTIVITY</p>
            <h2 id="history-heading">Allocation history</h2>
          </div>
          <span className="count-badge">{history.length} total</span>
        </div>
        {history.length === 0 ? (
          <p className="history-empty">
            No workloads yet. Create one above to see the agent in action.
          </p>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Workload</th>
                  <th>Allocated VM</th>
                  <th>CPU used</th>
                  <th>RAM used</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {history.slice(0, 8).map((entry) => (
                  <tr key={entry.id}>
                    <td>{entry.workloadName}</td>
                    <td>{entry.vmName}</td>
                    <td>{entry.cpuCores} cores</td>
                    <td>{entry.memoryGiB} GB</td>
                    <td>
                      <span className={`history-status ${entry.status.toLowerCase()}`}>
                        {entry.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <footer className="ca-footer">
        <span>Cloud Workload Allocator · Continuous Assessment Demo</span>
        <span>Rule-based Best-Fit Agent · Local simulation only</span>
      </footer>
    </main>
  );
}
