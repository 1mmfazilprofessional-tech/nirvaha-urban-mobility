import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Globe,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  StepForward,
} from 'lucide-react';
import { AwarenessLabView } from './components/AwarenessLabView';
import { BenchmarkView } from './components/BenchmarkView';
import { City3DViewport } from './components/City3DViewport';
import { DecisionLogView } from './components/DecisionLogView';
import { NetworkCanvas } from './components/NetworkCanvas';
import { SafetyVisionView } from './components/SafetyVisionView';
import { TwinConfiguratorPanel } from './components/TwinConfiguratorPanel';
import type {
  ControllerMode,
  HistoryPoint,
  RegionProfile,
  ScenarioItem,
  SimulationSnapshot,
  VehicleClass,
  ViewTab,
  WeatherCondition,
} from './types';

const DEFAULT_SCENARIOS: ScenarioItem[] = [
  {
    id: 'BALANCED_URBAN',
    name: 'Balanced Urban Arterial',
    description: 'Steady four-directional urban demand.',
    demand_multiplier: 1.0,
  },
  {
    id: 'TIDAL_MORNING_RUSH',
    name: 'Tidal Morning Peak Surge',
    description: 'Heavy inbound West-to-East and North-to-South surge.',
    demand_multiplier: 1.38,
  },
  {
    id: 'INCIDENT_SPILLBACK',
    name: 'Arterial Lane Incident & Spillback',
    description: 'Active lane obstruction triggering spillback protection.',
    demand_multiplier: 1.25,
  },
  {
    id: 'EMERGENCY_CORRIDOR',
    name: 'Priority Emergency Corridor',
    description: 'Dense arterial flow with coordinated ambulance preemption.',
    demand_multiplier: 1.22,
  },
  {
    id: 'PRESENT_RUSH_RAIN',
    name: 'Monsoon Rush & Road Construction',
    description: 'Heavy rain reducing friction + construction lane closure.',
    demand_multiplier: 1.28,
  },
  {
    id: 'FLOODED_SIGNAL_FAULT',
    name: 'Flooded Arterial & Signal Outage',
    description: 'Localized flooding and degraded intersection caution flash.',
    demand_multiplier: 1.15,
  },
  {
    id: 'SCHOOL_ZONE_PEAK',
    name: 'School Zone Drop-Off & Crosswalk Surge',
    description: 'High school-bus and pedestrian demand with 30 km/h ceiling.',
    demand_multiplier: 1.08,
  },
  {
    id: 'FUTURE_EV_AV_V2I_2035',
    name: '2035 Connected EV/AV Smart Corridor',
    description: 'High EV/AV fleet mix with predictive green-wave coordination.',
    demand_multiplier: 1.35,
  },
];

const LiveTrendChart: React.FC<{ history: HistoryPoint[] }> = ({ history }) => {
  const width = 540;
  const height = 128;
  const padL = 36;
  const padR = 12;
  const padT = 12;
  const padB = 22;

  const maxWait = Math.max(15, ...history.map((h) => h.avg_wait)) * 1.15;
  const maxQ = Math.max(10, ...history.map((h) => h.queued)) * 1.15;
  const tMin = history[0]?.t ?? 0;
  const tMax = Math.max(tMin + 10, history[history.length - 1]?.t ?? 10);

  const buildPath = (fn: (h: HistoryPoint) => number, maxVal: number) =>
    history
      .map((h) => {
        const x = padL + ((h.t - tMin) / Math.max(1, tMax - tMin)) * (width - padL - padR);
        const y = height - padB - (fn(h) / Math.max(1, maxVal)) * (height - padT - padB);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

  return (
    <div className="bg-[#111827] border border-slate-800/90 rounded-lg p-3">
      <div className="flex items-center justify-between text-xs pb-2 mb-1 border-b border-slate-800/70">
        <span className="font-medium text-slate-200">Live Network Telemetry</span>
        <div className="flex items-center gap-4 text-[11px] font-mono">
          <span className="text-sky-400">― Avg Wait (s)</span>
          <span className="text-amber-400">― Queued Vehicles</span>
        </div>
      </div>

      {history.length < 2 ? (
        <div className="h-28 flex items-center justify-center text-xs text-slate-500 font-mono">
          Collecting time-series samples...
        </div>
      ) : (
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-28 overflow-visible">
          {[0, 0.5, 1].map((f) => {
            const y = height - padB - f * (height - padT - padB);
            return (
              <g key={f}>
                <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="rgba(148,163,184,0.12)" strokeWidth="1" />
                <text x={padL - 5} y={y + 3} textAnchor="end" fill="#64748B" fontSize="9" fontFamily="JetBrains Mono">
                  {Math.round(f * maxWait)}s
                </text>
              </g>
            );
          })}
          <polyline fill="none" stroke="#38BDF8" strokeWidth="2" points={buildPath((h) => h.avg_wait, maxWait)} />
          <polyline fill="none" stroke="#F59E0B" strokeWidth="1.8" strokeDasharray="3 3" points={buildPath((h) => h.queued, maxQ)} />
          <text x={padL} y={height - 5} fill="#64748B" fontSize="9" fontFamily="JetBrains Mono">
            {tMin.toFixed(0)}s
          </text>
          <text x={width - padR} y={height - 5} textAnchor="end" fill="#64748B" fontSize="9" fontFamily="JetBrains Mono">
            {tMax.toFixed(0)}s
          </text>
        </svg>
      )}
    </div>
  );
};

export default function App() {
  const [activeTab, setActiveTab] = useState<ViewTab>('twin');
  const [viewportMode, setViewportMode] = useState<'3d' | '2d'>('3d');
  const [configOpen, setConfigOpen] = useState<boolean>(false);
  const [snapshot, setSnapshot] = useState<SimulationSnapshot | null>(null);
  const [scenarios, setScenarios] = useState<ScenarioItem[]>(DEFAULT_SCENARIOS);
  const [regions, setRegions] = useState<RegionProfile[]>([]);
  const [selectedIntersectionId, setSelectedIntersectionId] = useState<string>('I1');
  const [running, setRunning] = useState<boolean>(true);
  const [speedMultiplier, setSpeedMultiplier] = useState<number>(2);
  const [showHeatmap, setShowHeatmap] = useState<boolean>(false);
  const [emergencyClass, setEmergencyClass] = useState<VehicleClass>('AMBULANCE');
  const [downloadingZip, setDownloadingZip] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const inFlightRef = useRef<boolean>(false);

  const loadInitial = useCallback(async () => {
    try {
      const [stateRes, scenRes, regRes] = await Promise.all([
        fetch('/api/state'),
        fetch('/api/scenarios'),
        fetch('/api/regions'),
      ]);
      if (stateRes.ok) {
        const snap = (await stateRes.json()) as SimulationSnapshot;
        setSnapshot(snap);
        if (snap.intersections[0]) setSelectedIntersectionId(snap.intersections[0].id);
      }
      if (scenRes.ok) {
        const sData = (await scenRes.json()) as { scenarios?: ScenarioItem[] };
        if (sData.scenarios && sData.scenarios.length > 0) setScenarios(sData.scenarios);
      }
      if (regRes.ok) {
        const rData = (await regRes.json()) as { regions?: RegionProfile[] };
        if (rData.regions) setRegions(rData.regions);
      }
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  }, []);

  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

  const stepSimulation = useCallback(async (steps: number) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      const res = await fetch('/api/step', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ steps }),
      });
      if (res.ok) {
        setSnapshot((await res.json()) as SimulationSnapshot);
        setErrorMsg(null);
      }
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      inFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      void stepSimulation(speedMultiplier);
    }, 320);
    return () => clearInterval(id);
  }, [running, speedMultiplier, stepSimulation]);

  const syncIntersectionSelection = (snap: SimulationSnapshot) => {
    setSnapshot(snap);
    if (!snap.intersections.some((i) => i.id === selectedIntersectionId) && snap.intersections[0]) {
      setSelectedIntersectionId(snap.intersections[0].id);
    }
  };

  const handleModeChange = async (mode: ControllerMode) => {
    const res = await fetch('/api/mode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode }),
    });
    if (res.ok) setSnapshot((await res.json()) as SimulationSnapshot);
  };

  const handleScenarioReset = async (scenarioId: string) => {
    const res = await fetch('/api/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scenario_id: scenarioId,
        mode: snapshot?.mode ?? 'NIRVAHA_ADAPTIVE',
        density_scale: snapshot?.density_scale ?? 1.0,
      }),
    });
    if (res.ok) syncIntersectionSelection((await res.json()) as SimulationSnapshot);
  };

  const handleWeatherChange = async (weather: WeatherCondition) => {
    const res = await fetch('/api/weather', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ weather }),
    });
    if (res.ok) setSnapshot((await res.json()) as SimulationSnapshot);
  };

  const handleDensityChange = async (val: number) => {
    const res = await fetch('/api/density', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ density_scale: val }),
    });
    if (res.ok) setSnapshot((await res.json()) as SimulationSnapshot);
  };

  const handleDispatchEmergency = async () => {
    const res = await fetch('/api/emergency', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        exit_side: 'E',
        emergency_class: emergencyClass,
      }),
    });
    if (res.ok) {
      const payload = (await res.json()) as { snapshot: SimulationSnapshot };
      setSnapshot(payload.snapshot);
      setActiveTab('twin');
    }
  };

  const primaryInternalLink = useMemo(
    () =>
      snapshot?.links.find((l) => l.is_internal) ??
      snapshot?.links.find((l) => l.is_entry) ??
      null,
    [snapshot]
  );

  const primaryIncidentActive = primaryInternalLink?.incident_active ?? false;

  const handleToggleIncident = async () => {
    if (!primaryInternalLink) return;
    const res = await fetch('/api/incident', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        link_id: primaryInternalLink.id,
        active: !primaryIncidentActive,
        lane: 0,
        pos: Math.min(140, Math.max(40, primaryInternalLink.length * 0.5)),
        reason: 'Stalled heavy vehicle blocking outer lane',
        kind: 'BREAKDOWN',
      }),
    });
    if (res.ok) {
      const payload = (await res.json()) as { snapshot: SimulationSnapshot };
      setSnapshot(payload.snapshot);
    }
  };

  const handleToggleFault = async (intersectionId: string, active: boolean) => {
    const res = await fetch('/api/fault', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ intersection_id: intersectionId, active }),
    });
    if (res.ok) {
      const payload = (await res.json()) as { snapshot: SimulationSnapshot };
      setSnapshot(payload.snapshot);
    }
  };

  const handleLaunchFromAwareness = async (opts: {
    scenario_id: string;
    region_id?: string;
    weather?: WeatherCondition;
    mode?: ControllerMode;
  }) => {
    const res = await fetch('/api/configure', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scenario_id: opts.scenario_id,
        region_id: opts.region_id ?? snapshot?.geography.region_id ?? 'GLOBAL_URBAN_2X2',
        weather: opts.weather ?? 'CLEAR',
        mode: opts.mode ?? snapshot?.mode ?? 'NIRVAHA_ADAPTIVE',
      }),
    });
    if (res.ok) {
      syncIntersectionSelection((await res.json()) as SimulationSnapshot);
      setActiveTab('twin');
    }
  };

  const handleDownloadZip = async () => {
    if (downloadingZip) return;
    setDownloadingZip(true);
    try {
      const res = await fetch('/api/download-zip');
      if (!res.ok) throw new Error(`Download failed (HTTP ${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'nirvaha_platform.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setDownloadingZip(false);
    }
  };

  const selectedIntersection = useMemo(
    () =>
      snapshot?.intersections.find((i) => i.id === selectedIntersectionId) ??
      snapshot?.intersections[0] ??
      null,
    [snapshot, selectedIntersectionId]
  );

  const modeLabel = (m: ControllerMode) => {
    if (m === 'NIRVAHA_V2I_PREDICTIVE') return 'NIRVĀHA V2I Predictive';
    if (m === 'NIRVAHA_ADAPTIVE') return 'NIRVĀHA Adaptive';
    return 'Fixed-Time Baseline';
  };

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex flex-col">
      {/* Strict 3-Zone Top Bar Contract (1-element Brand | 5 single-line nav links | 1 Primary CTA) */}
      <header className="flex items-center justify-between gap-8 px-6 py-3.5 border-b border-slate-800/80 bg-[#0D131F]">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('twin');
          }}
          className="font-display text-lg font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0"
        >
          NIRVĀHA
        </a>

        <nav className="flex items-center gap-6 overflow-x-auto text-sm font-medium">
          {(
            [
              ['twin', 'Spatial Twin'],
              ['awareness', 'Awareness Lab'],
              ['decisions', 'Decision Log'],
              ['safety', 'Safety & Vision'],
              ['benchmarks', 'Benchmarks'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === id
                  ? 'border-sky-500 text-slate-100'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="flex items-center shrink-0">
          <button
            onClick={() => void handleDispatchEmergency()}
            className="px-4 py-2 text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            Dispatch Emergency
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-[1440px] mx-auto px-6 py-5 space-y-5">
        {errorMsg && (
          <div className="border border-red-800/80 bg-red-950/30 text-red-300 text-xs rounded-md px-4 py-2.5">
            Simulation bridge notice: {errorMsg}
          </div>
        )}

        {!snapshot ? (
          <div className="border border-slate-800 bg-[#111827] rounded-lg p-12 text-center text-sm text-slate-400 font-mono">
            Initializing Python deterministic traffic simulation engine...
          </div>
        ) : (
          <>
            {/* Quiet Unboxed Context Strip + 5-Metric KPI Row */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-4 text-xs text-slate-400">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-slate-200 font-medium">{snapshot.geography.region_name}</span>
                  <span aria-hidden="true">·</span>
                  <span>{snapshot.scenario_name}</span>
                  <span aria-hidden="true">·</span>
                  <span>{modeLabel(snapshot.mode)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {snapshot.geography.deployment_context} · {snapshot.metrics.sim_time_s.toFixed(1)}s
                  </span>
                  {snapshot.emergency_corridor.active && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-red-400 font-semibold">
                        Emergency Corridor: {snapshot.emergency_corridor.vehicle_id} ({snapshot.emergency_corridor.nodes.join(' → ')})
                      </span>
                    </>
                  )}
                </div>

                <div className="font-mono tabular-nums text-[11px] text-slate-500">
                  Active: {snapshot.metrics.active_vehicles} · EV/Clean: {snapshot.metrics.zero_emission_share_pct.toFixed(0)}% · Logged: {snapshot.db_summary?.decisions_logged ?? 0}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 border border-slate-800/90 bg-[#111827] rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-800/80">
                <div className="p-3.5">
                  <div className="text-[11px] text-slate-400">Avg Vehicle Wait</div>
                  <div className="text-xl font-mono tabular-nums font-semibold text-slate-100 mt-1">
                    {snapshot.metrics.avg_wait_time_s.toFixed(1)}s
                  </div>
                </div>
                <div className="p-3.5">
                  <div className="text-[11px] text-slate-400">Network Throughput</div>
                  <div className="text-xl font-mono tabular-nums font-semibold text-emerald-400 mt-1">
                    {snapshot.metrics.throughput_veh_per_hr.toFixed(0)} <span className="text-xs font-normal text-slate-400">veh/h</span>
                  </div>
                </div>
                <div className="p-3.5">
                  <div className="text-[11px] text-slate-400">Queued Vehicles</div>
                  <div className="text-xl font-mono tabular-nums font-semibold text-amber-400 mt-1">
                    {snapshot.metrics.total_queued_vehicles} <span className="text-xs font-normal text-slate-400">(max {snapshot.metrics.max_queue_observed})</span>
                  </div>
                </div>
                <div className="p-3.5">
                  <div className="text-[11px] text-slate-400">Pedestrian Avg Wait</div>
                  <div className="text-xl font-mono tabular-nums font-semibold text-sky-400 mt-1">
                    {snapshot.metrics.ped_avg_wait_s.toFixed(1)}s
                  </div>
                </div>
                <div className="p-3.5">
                  <div className="text-[11px] text-slate-400">Emergency Delay</div>
                  <div className="text-xl font-mono tabular-nums font-semibold text-slate-100 mt-1">
                    {snapshot.metrics.emergency_delay_s.toFixed(1)}s
                  </div>
                </div>
              </div>
            </div>

            {activeTab === 'twin' && (
              <div className="space-y-4">
                {configOpen && (
                  <TwinConfiguratorPanel
                    snapshot={snapshot}
                    regions={regions}
                    onClose={() => setConfigOpen(false)}
                    onConfigured={syncIntersectionSelection}
                  />
                )}

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                  {/* Left Zone: 3D Spatial Twin / 2D Engineering Plan + Live Telemetry */}
                  <div className="lg:col-span-8 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-1 p-1 bg-[#111827] border border-slate-800 rounded-md">
                        <button
                          onClick={() => setViewportMode('3d')}
                          className={`px-3 py-1 text-xs font-medium rounded whitespace-nowrap ${
                            viewportMode === '3d' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          3D Spatial City
                        </button>
                        <button
                          onClick={() => setViewportMode('2d')}
                          className={`px-3 py-1 text-xs font-medium rounded whitespace-nowrap ${
                            viewportMode === '2d' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          2D Engineering Plan
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => setConfigOpen((o) => !o)}
                          className="px-3 py-1.5 text-xs font-medium bg-[#111827] hover:bg-slate-800 border border-slate-700 text-slate-200 rounded flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <Globe className="w-3.5 h-3.5 text-sky-400" />
                          {configOpen ? 'Close City Config' : 'Configure City / GeoJSON'}
                        </button>

                        <button
                          onClick={() => void handleDownloadZip()}
                          disabled={downloadingZip}
                          className="px-3 py-1.5 text-xs font-medium bg-[#111827] hover:bg-slate-800 border border-slate-700 text-slate-200 rounded flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60"
                        >
                          <Download className="w-3.5 h-3.5 text-emerald-400" />
                          {downloadingZip ? 'Preparing ZIP...' : 'Download ZIP'}
                        </button>
                      </div>
                    </div>

                    {viewportMode === '3d' ? (
                      <City3DViewport
                        snapshot={snapshot}
                        selectedIntersectionId={selectedIntersectionId}
                        onSelectIntersection={setSelectedIntersectionId}
                        showHeatmap={showHeatmap}
                        onSwitchTo2D={() => setViewportMode('2d')}
                      />
                    ) : (
                      <NetworkCanvas
                        snapshot={snapshot}
                        selectedIntersectionId={selectedIntersectionId}
                        onSelectIntersection={setSelectedIntersectionId}
                        showHeatmap={showHeatmap}
                        onSwitchTo3D={() => setViewportMode('3d')}
                      />
                    )}

                    <LiveTrendChart history={snapshot.history} />
                  </div>

                  {/* Right Zone: Operations Controls & Intersection Inspector */}
                  <div className="lg:col-span-4 space-y-4">
                    <div className="bg-[#111827] border border-slate-800/90 rounded-lg p-4 space-y-3.5">
                      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-800/80">
                        <span className="font-display text-sm font-semibold text-slate-100">
                          Operations Control
                        </span>

                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => setRunning((r) => !r)}
                            className={`px-2.5 py-1.5 text-xs font-medium rounded flex items-center gap-1 whitespace-nowrap shrink-0 ${
                              running
                                ? 'bg-amber-600/20 text-amber-300 border border-amber-700/60 hover:bg-amber-600/30'
                                : 'bg-emerald-600 text-white hover:bg-emerald-500'
                            }`}
                          >
                            {running ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                            {running ? 'Pause' : 'Run'}
                          </button>
                          <button
                            onClick={() => void stepSimulation(1)}
                            disabled={running}
                            className="px-2 py-1.5 text-xs bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 rounded border border-slate-700 flex items-center gap-1 whitespace-nowrap shrink-0"
                            title="Advance 0.25s"
                          >
                            <StepForward className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => void handleScenarioReset(snapshot.scenario_id)}
                            className="px-2 py-1.5 text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 rounded border border-slate-700 flex items-center gap-1 whitespace-nowrap shrink-0"
                            title="Reset scenario"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* 3-Way Controller Mode */}
                      <div className="space-y-1.5">
                        <div className="text-xs text-slate-400">Signal Scheduling Mode</div>
                        <div className="grid grid-cols-3 gap-1 p-1 bg-[#0D131F] border border-slate-800 rounded-md">
                          {(
                            [
                              ['FIXED_TIME', 'Fixed-Time', 'bg-amber-600 text-white'],
                              ['NIRVAHA_ADAPTIVE', 'Adaptive', 'bg-emerald-600 text-white'],
                              ['NIRVAHA_V2I_PREDICTIVE', 'V2I Pred', 'bg-sky-600 text-white'],
                            ] as const
                          ).map(([mId, lbl, activeCls]) => (
                            <button
                              key={mId}
                              onClick={() => void handleModeChange(mId)}
                              className={`py-1.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                                snapshot.mode === mId ? activeCls : 'text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              {lbl}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Scenario & Weather */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div className="space-y-1">
                          <label className="text-[11px] text-slate-400">Scenario</label>
                          <select
                            value={snapshot.scenario_id}
                            onChange={(e) => void handleScenarioReset(e.target.value)}
                            className="w-full bg-[#0D131F] border border-slate-800 text-xs text-slate-200 rounded px-2 py-1.5"
                          >
                            {scenarios.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="space-y-1">
                          <label className="text-[11px] text-slate-400">Weather Physics</label>
                          <select
                            value={snapshot.weather.condition}
                            onChange={(e) => void handleWeatherChange(e.target.value as WeatherCondition)}
                            className="w-full bg-[#0D131F] border border-slate-800 text-xs text-slate-200 rounded px-2 py-1.5"
                          >
                            <option value="CLEAR">Clear & Dry</option>
                            <option value="HEAVY_RAIN">Heavy Rain</option>
                            <option value="DENSE_FOG">Dense Fog</option>
                            <option value="FLOODED_ROAD">Flooded Road</option>
                          </select>
                        </div>
                      </div>

                      {/* Speed & Emergency Unit */}
                      <div className="grid grid-cols-2 gap-2.5">
                        <div className="space-y-1">
                          <label className="text-[11px] text-slate-400">Sim Rate</label>
                          <select
                            value={speedMultiplier}
                            onChange={(e) => setSpeedMultiplier(Number(e.target.value))}
                            className="w-full bg-[#0D131F] border border-slate-800 text-xs font-mono text-slate-200 rounded px-2 py-1.5"
                          >
                            <option value={1}>0.75x Real-Time</option>
                            <option value={2}>1.5x Normal</option>
                            <option value={4}>3.0x Accelerated</option>
                            <option value={8}>6.0x Fast</option>
                          </select>
                        </div>

                        <div className="space-y-1">
                          <label className="text-[11px] text-slate-400">Emergency Unit</label>
                          <select
                            value={emergencyClass}
                            onChange={(e) => setEmergencyClass(e.target.value as VehicleClass)}
                            className="w-full bg-[#0D131F] border border-slate-800 text-xs text-slate-200 rounded px-2 py-1.5"
                          >
                            <option value="AMBULANCE">Ambulance</option>
                            <option value="FIRE_ENGINE">Fire Engine</option>
                            <option value="POLICE">Police Interceptor</option>
                          </select>
                        </div>
                      </div>

                      {/* Density Slider */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-400">Demand Density</span>
                          <span className="font-mono tabular-nums text-slate-200">
                            {snapshot.density_scale.toFixed(2)}×
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0.4}
                          max={1.8}
                          step={0.1}
                          value={snapshot.density_scale}
                          onChange={(e) => void handleDensityChange(Number(e.target.value))}
                          className="w-full accent-sky-500 cursor-pointer"
                        />
                      </div>

                      {/* Incident, Signal Fault & Heatmap Toggles */}
                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <button
                          onClick={() => void handleToggleIncident()}
                          disabled={!primaryInternalLink}
                          className={`px-2.5 py-2 text-xs font-medium rounded border flex items-center justify-center gap-1.5 whitespace-nowrap ${
                            primaryIncidentActive
                              ? 'bg-red-950/40 border-red-700/70 text-red-300 hover:bg-red-950/60'
                              : 'bg-[#0D131F] border-slate-800 text-slate-300 hover:border-slate-700'
                          }`}
                        >
                          <AlertTriangle className="w-3.5 h-3.5" />
                          {primaryIncidentActive ? 'Clear Lane Block' : 'Lane Incident'}
                        </button>

                        <button
                          onClick={() => setShowHeatmap((h) => !h)}
                          className={`px-2.5 py-2 text-xs font-medium rounded border whitespace-nowrap ${
                            showHeatmap
                              ? 'bg-sky-950/50 border-sky-700 text-sky-300'
                              : 'bg-[#0D131F] border-slate-800 text-slate-300 hover:border-slate-700'
                          }`}
                        >
                          {showHeatmap ? 'Hide Congestion' : 'Congestion Heat'}
                        </button>
                      </div>
                    </div>

                    {/* Selected Intersection Inspector */}
                    {selectedIntersection && (
                      <div className="bg-[#111827] border border-slate-800/90 rounded-lg p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-800/80">
                          <div>
                            <div className="font-display text-sm font-semibold text-slate-100">
                              {selectedIntersection.id} · {selectedIntersection.name}
                            </div>
                            <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                              {selectedIntersection.signal_fault_flash ? 'Caution Amber Flash Active' : 'Deterministic Signal Control'}
                            </div>
                          </div>

                          <div className="flex items-center gap-1">
                            {snapshot.intersections.map((inst) => (
                              <button
                                key={inst.id}
                                onClick={() => setSelectedIntersectionId(inst.id)}
                                className={`px-2 py-1 text-[11px] font-mono rounded ${
                                  selectedIntersection.id === inst.id
                                    ? 'bg-sky-600 text-white'
                                    : 'bg-[#0D131F] text-slate-400 hover:text-slate-200'
                                }`}
                              >
                                {inst.id}
                              </button>
                            ))}
                            <button
                              onClick={() =>
                                void handleToggleFault(
                                  selectedIntersection.id,
                                  !selectedIntersection.signal_fault_flash
                                )
                              }
                              className={`p-1 rounded border ${
                                selectedIntersection.signal_fault_flash
                                  ? 'bg-amber-950/50 border-amber-600 text-amber-300'
                                  : 'bg-[#0D131F] border-slate-800 text-slate-400 hover:text-amber-300'
                              }`}
                              title="Toggle intersection signal cabinet fault"
                            >
                              <ShieldAlert className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3 text-xs">
                          <div>
                            <div className="text-slate-400">Active Phase</div>
                            <div className="font-mono font-semibold text-emerald-400 mt-0.5">
                              {selectedIntersection.signal_fault_flash
                                ? 'CAUTION_FLASH'
                                : selectedIntersection.in_all_red
                                  ? 'ALL_RED_CLEARANCE'
                                  : selectedIntersection.in_yellow
                                    ? `${selectedIntersection.active_phase} (YEL)`
                                    : selectedIntersection.active_phase}
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="text-slate-400">Phase Timer</div>
                            <div className="font-mono tabular-nums text-slate-200 mt-0.5">
                              {selectedIntersection.phase_elapsed.toFixed(1)}s / {selectedIntersection.phase_target.toFixed(0)}s
                            </div>
                          </div>
                        </div>

                        <div className="border border-slate-800/80 rounded overflow-hidden">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead>
                              <tr className="bg-[#0D131F] border-b border-slate-800 text-[11px] font-mono text-slate-400">
                                <th className="py-1.5 px-2">App</th>
                                <th className="py-1.5 px-2">Thru</th>
                                <th className="py-1.5 px-2">Turn</th>
                                <th className="py-1.5 px-2 text-right">Queue</th>
                                <th className="py-1.5 px-2 text-right">Ped</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/60 font-mono tabular-nums">
                              {(['N', 'E', 'S', 'W'] as const).map((dir) => {
                                const sig = selectedIntersection.signals[dir];
                                const colorText = (c: 'RED' | 'YELLOW' | 'GREEN') =>
                                  c === 'GREEN'
                                    ? 'text-emerald-400'
                                    : c === 'YELLOW'
                                      ? 'text-amber-400'
                                      : 'text-red-400';
                                return (
                                  <tr key={dir}>
                                    <td className="py-1.5 px-2 text-slate-200">{dir}</td>
                                    <td className={`py-1.5 px-2 ${colorText(sig.through)}`}>{sig.through}</td>
                                    <td className={`py-1.5 px-2 ${colorText(sig.left)}`}>{sig.left}</td>
                                    <td className="py-1.5 px-2 text-right text-slate-200">
                                      {selectedIntersection.queues[dir]}
                                    </td>
                                    <td className="py-1.5 px-2 text-right text-slate-300">
                                      {sig.ped_walk ? 'WALK' : sig.ped_waiting}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>

                        <div className="pt-1 border-t border-slate-800/70 text-xs text-slate-300">
                          <span className="text-slate-500">Decision Rationale: </span>
                          {selectedIntersection.last_reason}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'awareness' && (
              <AwarenessLabView onLaunchScenario={handleLaunchFromAwareness} />
            )}

            {activeTab === 'decisions' && <DecisionLogView decisions={snapshot.decisions} />}

            {activeTab === 'safety' && (
              <SafetyVisionView
                alerts={snapshot.alerts}
                intersections={snapshot.intersections}
                selectedIntersectionId={selectedIntersectionId}
                onSelectIntersection={setSelectedIntersectionId}
                onToggleFault={handleToggleFault}
                simTime={snapshot.metrics.sim_time_s}
              />
            )}

            {activeTab === 'benchmarks' && (
              <BenchmarkView
                scenarios={scenarios}
                currentScenarioId={snapshot.scenario_id}
                densityScale={snapshot.density_scale}
                geography={snapshot.geography}
                weather={snapshot.weather.condition}
              />
            )}
          </>
        )}
      </main>
    </div>
  );
}
