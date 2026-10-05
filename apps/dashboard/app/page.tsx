"use client";

import { useState } from "react";
import { Activity, BarChart3, Moon, Sun } from "lucide-react";
import { ExperimentResults } from "./experiment-results";
import { LiveSimulator } from "./live-simulator";

type DashboardView = "simulator" | "results";

export default function DashboardPage() {
  const [view, setView] = useState<DashboardView>("simulator");
  const [dark, setDark] = useState(false);

  return (
    <main className={`app-shell${dark ? " dark-theme" : ""}`} data-theme={dark ? "dark" : "light"}>
      <header className="topbar">
        <a className="brand" href="#main" aria-label="Cloud allocator dashboard home">
          <span className="brand-mark">
            <Activity size={20} strokeWidth={2.2} />
          </span>
          <span>
            <strong>Allocator</strong>
            <small>SIMULATION CONSOLE</small>
          </span>
        </a>
        <nav className="primary-nav" aria-label="Dashboard sections">
          <button
            type="button"
            className={view === "simulator" ? "active" : ""}
            onClick={() => setView("simulator")}
            aria-current={view === "simulator" ? "page" : undefined}
          >
            <Activity size={16} />
            Live simulator
          </button>
          <button
            type="button"
            className={view === "results" ? "active" : ""}
            onClick={() => setView("results")}
            aria-current={view === "results" ? "page" : undefined}
          >
            <BarChart3 size={16} />
            Experiment results
          </button>
        </nav>
        <div className="topbar-end">
          <span className="phase-tag">PHASE 4</span>
          <button
            className="icon-button theme-button"
            type="button"
            onClick={() => setDark((current) => !current)}
            aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
            title={dark ? "Switch to light theme" : "Switch to dark theme"}
          >
            {dark ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        </div>
      </header>
      <div className="page-title-band" id="main">
        <div>
          <div className="section-kicker">CLOUD WORKLOAD ALLOCATOR</div>
          <h1>{view === "simulator" ? "Live simulator" : "Experiment results"}</h1>
        </div>
        <span className="environment-label">
          <i /> Seeded discrete-event model
        </span>
      </div>
      {view === "simulator" ? <LiveSimulator /> : <ExperimentResults />}
      <footer className="footer">
        <span>CS205B CA-2 · Case Study #39</span>
        <span>Deterministic simulation · results are experiment-derived</span>
      </footer>
    </main>
  );
}
