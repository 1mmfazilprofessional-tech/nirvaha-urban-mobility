import React, { useState } from 'react';
import { Download, Play } from 'lucide-react';
import { EquationsView } from './EquationsView';
import type {
  BenchmarkResult,
  GeographySnapshot,
  HistoryPoint,
  ScenarioItem,
  WeatherCondition,
} from '../types';

interface BenchmarkViewProps {
  scenarios: ScenarioItem[];
  currentScenarioId: string;
  densityScale: number;
  geography: GeographySnapshot;
  weather: WeatherCondition;
}

const TriLineChart: React.FC<{
  title: string;
  unit: string;
  fixedSeries: HistoryPoint[];
  adaptiveSeries: HistoryPoint[];
  v2iSeries: HistoryPoint[];
  accessor: (p: HistoryPoint) => number;
}> = ({ title, unit, fixedSeries, adaptiveSeries, v2iSeries, accessor }) => {
  const width = 520;
  const height = 180;
  const padL = 42;
  const padR = 14;
  const padT = 14;
  const padB = 26;

  const allVals = [
    ...fixedSeries.map(accessor),
    ...adaptiveSeries.map(accessor),
    ...v2iSeries.map(accessor),
    1,
  ];
  const maxY = Math.max(...allVals) * 1.12;
  const maxT = Math.max(
    fixedSeries[fixedSeries.length - 1]?.t ?? 10,
    adaptiveSeries[adaptiveSeries.length - 1]?.t ?? 10,
    v2iSeries[v2iSeries.length - 1]?.t ?? 10
  );

  const toPoints = (pts: HistoryPoint[]) =>
    pts
      .map((p) => {
        const x = padL + (p.t / Math.max(1, maxT)) * (width - padL - padR);
        const y = height - padB - (accessor(p) / Math.max(1e-3, maxY)) * (height - padT - padB);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

  return (
    <div className="bg-[#111827] border border-slate-800/90 rounded-lg p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 mb-2 border-b border-slate-800/70">
        <span className="text-xs font-medium text-slate-200">{title}</span>
        <div className="flex items-center gap-3 text-[11px] font-mono">
          <span className="text-amber-400">― Fixed-Time</span>
          <span className="text-emerald-400">― Adaptive</span>
          <span className="text-sky-400">― V2I Predictive</span>
        </div>
      </div>

      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-44 overflow-visible">
        {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
          const y = height - padB - frac * (height - padT - padB);
          const val = (frac * maxY).toFixed(0);
          return (
            <g key={frac}>
              <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="rgba(148,163,184,0.12)" strokeWidth="1" />
              <text x={padL - 6} y={y + 3} textAnchor="end" fill="#64748B" fontSize="9" fontFamily="JetBrains Mono">
                {val}{unit}
              </text>
            </g>
          );
        })}

        {fixedSeries.length > 1 && (
          <polyline fill="none" stroke="#F59E0B" strokeWidth="1.8" strokeDasharray="4 3" points={toPoints(fixedSeries)} />
        )}
        {adaptiveSeries.length > 1 && (
          <polyline fill="none" stroke="#22C55E" strokeWidth="2.1" points={toPoints(adaptiveSeries)} />
        )}
        {v2iSeries.length > 1 && (
          <polyline fill="none" stroke="#38BDF8" strokeWidth="2.1" points={toPoints(v2iSeries)} />
        )}

        <text x={padL} y={height - 6} fill="#64748B" fontSize="9" fontFamily="JetBrains Mono">
          0s
        </text>
        <text x={width - padR} y={height - 6} textAnchor="end" fill="#64748B" fontSize="9" fontFamily="JetBrains Mono">
          {maxT.toFixed(0)}s
        </text>
      </svg>
    </div>
  );
};

export const BenchmarkView: React.FC<BenchmarkViewProps> = ({
  scenarios,
  currentScenarioId,
  densityScale,
  geography,
  weather,
}) => {
  const [subView, setSubView] = useState<'compare' | 'equations'>('compare');
  const [scenarioId, setScenarioId] = useState(currentScenarioId || 'TIDAL_MORNING_RUSH');
  const [durationS, setDurationS] = useState(180);
  const [seed, setSeed] = useState(101);
  const [running, setRunning] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [result, setResult] = useState<BenchmarkResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runComparison = async () => {
    setRunning(true);
    setError(null);
    try {
      const res = await fetch('/api/compare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scenario_id: scenarioId,
          duration_s: durationS,
          seed,
          density_scale: densityScale,
          region_id: geography.region_id,
          topology: geography.topology,
          traffic_side: geography.traffic_side,
          weather,
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Benchmark execution failed');
      }
      const data = (await res.json()) as BenchmarkResult;
      setResult(data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setRunning(false);
    }
  };

  const downloadCsv = async () => {
    setDownloading(true);
    try {
      const res = await fetch('/api/compare/csv', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scenario_id: scenarioId,
          duration_s: durationS,
          seed,
          density_scale: densityScale,
          region_id: geography.region_id,
        }),
      });
      if (!res.ok) throw new Error('CSV export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nirvaha_benchmark_${scenarioId.toLowerCase()}_${seed}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setDownloading(false);
    }
  };

  const rows = result
    ? [
        {
          label: 'Average Vehicle Waiting Time',
          fixed: `${result.fixed_time.avg_wait_time_s.toFixed(2)} s`,
          adaptive: `${result.nirvaha_adaptive.avg_wait_time_s.toFixed(2)} s`,
          v2i: `${result.nirvaha_v2i_predictive.avg_wait_time_s.toFixed(2)} s`,
          deltaAdapt: result.deltas.avg_wait_reduction_pct,
          deltaV2i: result.deltas.v2i_avg_wait_reduction_pct,
          suffix: '%',
        },
        {
          label: 'Average Trip Travel Time',
          fixed: `${result.fixed_time.avg_travel_time_s.toFixed(2)} s`,
          adaptive: `${result.nirvaha_adaptive.avg_travel_time_s.toFixed(2)} s`,
          v2i: `${result.nirvaha_v2i_predictive.avg_travel_time_s.toFixed(2)} s`,
          deltaAdapt: result.deltas.travel_time_reduction_pct,
          deltaV2i: null,
          suffix: '%',
        },
        {
          label: 'Maximum Queue Length Observed',
          fixed: `${result.fixed_time.max_queue_observed} veh`,
          adaptive: `${result.nirvaha_adaptive.max_queue_observed} veh`,
          v2i: `${result.nirvaha_v2i_predictive.max_queue_observed} veh`,
          deltaAdapt: result.deltas.max_queue_reduction_pct,
          deltaV2i: null,
          suffix: '%',
        },
        {
          label: 'Network Vehicle Throughput',
          fixed: `${result.fixed_time.throughput_veh_per_hr.toFixed(0)} veh/h`,
          adaptive: `${result.nirvaha_adaptive.throughput_veh_per_hr.toFixed(0)} veh/h`,
          v2i: `${result.nirvaha_v2i_predictive.throughput_veh_per_hr.toFixed(0)} veh/h`,
          deltaAdapt: result.deltas.throughput_gain_pct,
          deltaV2i: result.deltas.v2i_throughput_gain_pct,
          suffix: '%',
        },
        {
          label: 'Intersection Box Utilization',
          fixed: `${result.fixed_time.intersection_utilization_pct.toFixed(1)}%`,
          adaptive: `${result.nirvaha_adaptive.intersection_utilization_pct.toFixed(1)}%`,
          v2i: `${result.nirvaha_v2i_predictive.intersection_utilization_pct.toFixed(1)}%`,
          deltaAdapt: null,
          deltaV2i: null,
          suffix: '',
        },
        {
          label: 'Emergency Vehicle Delay',
          fixed: `${result.fixed_time.emergency_delay_s.toFixed(2)} s`,
          adaptive: `${result.nirvaha_adaptive.emergency_delay_s.toFixed(2)} s`,
          v2i: `${result.nirvaha_v2i_predictive.emergency_delay_s.toFixed(2)} s`,
          deltaAdapt: result.deltas.emergency_delay_reduction_pct,
          deltaV2i: result.deltas.v2i_emergency_delay_reduction_pct,
          suffix: '%',
        },
        {
          label: 'Pedestrian Average Waiting Time',
          fixed: `${result.fixed_time.ped_avg_wait_s.toFixed(2)} s`,
          adaptive: `${result.nirvaha_adaptive.ped_avg_wait_s.toFixed(2)} s`,
          v2i: `${result.nirvaha_v2i_predictive.ped_avg_wait_s.toFixed(2)} s`,
          deltaAdapt: result.deltas.ped_wait_reduction_pct,
          deltaV2i: null,
          suffix: '%',
        },
        {
          label: 'Queue Spillback Events',
          fixed: `${result.fixed_time.spillback_events}`,
          adaptive: `${result.nirvaha_adaptive.spillback_events}`,
          v2i: `${result.nirvaha_v2i_predictive.spillback_events}`,
          deltaAdapt: null,
          deltaV2i: null,
          suffix: '',
        },
        {
          label: 'Simulated TTC Warnings',
          fixed: `${result.fixed_time.ttc_warnings}`,
          adaptive: `${result.nirvaha_adaptive.ttc_warnings}`,
          v2i: `${result.nirvaha_v2i_predictive.ttc_warnings}`,
          deltaAdapt: null,
          deltaV2i: null,
          suffix: '',
        },
        {
          label: 'Signal Switch Frequency',
          fixed: `${result.fixed_time.signal_switches_per_min.toFixed(2)} /min`,
          adaptive: `${result.nirvaha_adaptive.signal_switches_per_min.toFixed(2)} /min`,
          v2i: `${result.nirvaha_v2i_predictive.signal_switches_per_min.toFixed(2)} /min`,
          deltaAdapt: null,
          deltaV2i: null,
          suffix: '',
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-[#111827] border border-slate-800 rounded-md">
          <button
            onClick={() => setSubView('compare')}
            className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap ${
              subView === 'compare' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            3-Way Scientific Benchmark
          </button>
          <button
            onClick={() => setSubView('equations')}
            className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap ${
              subView === 'equations' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Mathematical Formulation & Limits
          </button>
        </div>

        <span className="text-xs font-mono text-slate-400">
          Environment: {geography.region_name} · {geography.traffic_side} · {weather}
        </span>
      </div>

      {subView === 'equations' ? (
        <EquationsView />
      ) : (
        <>
          <div className="bg-[#111827] border border-slate-800/90 rounded-lg p-4 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-100">
                3-Way Benchmark: Fixed-Time vs NIRVĀHA Adaptive vs V2I Predictive
              </h2>
              <p className="text-xs text-slate-400 mt-0.5 max-w-2xl">
                Executes all three controllers inside the deterministic Python simulator under identical demand seeds, regional traffic rules, weather friction, and hard safety invariants.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="flex flex-col gap-1">
                <label className="text-[11px] text-slate-400">Scenario</label>
                <select
                  value={scenarioId}
                  onChange={(e) => setScenarioId(e.target.value)}
                  className="bg-[#0D131F] border border-slate-800 text-xs font-mono text-slate-200 rounded px-3 py-1.5"
                >
                  {scenarios.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[11px] text-slate-400">Horizon</label>
                <select
                  value={durationS}
                  onChange={(e) => setDurationS(Number(e.target.value))}
                  className="bg-[#0D131F] border border-slate-800 text-xs font-mono text-slate-200 rounded px-3 py-1.5"
                >
                  <option value={120}>120s (480 ticks)</option>
                  <option value={180}>180s (720 ticks)</option>
                  <option value={240}>240s (960 ticks)</option>
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[11px] text-slate-400">Seed</label>
                <input
                  type="number"
                  value={seed}
                  onChange={(e) => setSeed(Number(e.target.value) || 101)}
                  className="w-20 bg-[#0D131F] border border-slate-800 text-xs font-mono tabular-nums text-slate-200 rounded px-2.5 py-1.5"
                />
              </div>

              <button
                onClick={() => void runComparison()}
                disabled={running}
                className="px-4 py-2 text-xs font-medium bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white rounded flex items-center gap-2 whitespace-nowrap shrink-0 mt-4"
              >
                <Play className="w-3.5 h-3.5" />
                {running ? 'Running Simulation...' : 'Run 3-Way Comparison'}
              </button>

              {result && (
                <button
                  onClick={() => void downloadCsv()}
                  disabled={downloading}
                  className="px-3 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded flex items-center gap-1.5 whitespace-nowrap shrink-0 mt-4"
                >
                  <Download className="w-3.5 h-3.5" />
                  {downloading ? 'Exporting...' : 'Export CSV'}
                </button>
              )}
            </div>
          </div>

          {error && (
            <div className="border border-red-800 bg-red-950/30 text-red-300 text-xs rounded-lg p-3">
              {error}
            </div>
          )}

          {!result && !running && (
            <div className="bg-[#111827] border border-slate-800/90 rounded-lg p-10 text-center space-y-2">
              <div className="text-sm text-slate-300">
                Select a scenario and run a 3-way Python comparison to measure exact controller performance across 10 metrics.
              </div>
              <div className="text-xs text-slate-500">
                Simulation results apply to the configured synthetic/map-based environment; real-world corridor certification requires field detector calibration.
              </div>
            </div>
          )}

          {result && (
            <>
              <div className="bg-[#111827] border border-slate-800/90 rounded-lg overflow-hidden">
                <div className="px-4 py-2.5 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                  <span>
                    Measured Results · {result.scenario_name} · {result.duration_s}s horizon · Seed {result.seed}
                  </span>
                  <span className="font-mono tabular-nums">
                    Switches: Fixed {result.decision_counts.fixed_time} · Adaptive {result.decision_counts.nirvaha_adaptive} · V2I {result.decision_counts.nirvaha_v2i_predictive}
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#0D131F] border-b border-slate-800 text-[11px] font-mono text-slate-400">
                        <th className="py-2.5 px-4">Performance Metric</th>
                        <th className="py-2.5 px-4 text-right">A. Fixed-Time</th>
                        <th className="py-2.5 px-4 text-right">B. NIRVĀHA Adaptive</th>
                        <th className="py-2.5 px-4 text-right">C. NIRVĀHA V2I</th>
                        <th className="py-2.5 px-4 text-right">Adaptive vs Fixed</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {rows.map((r) => (
                        <tr key={r.label} className="hover:bg-slate-800/30">
                          <td className="py-2.5 px-4 font-medium text-slate-200">{r.label}</td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-amber-300">
                            {r.fixed}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-400 font-semibold">
                            {r.adaptive}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-sky-400 font-semibold">
                            {r.v2i}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                            {r.deltaAdapt === null ? (
                              <span className="text-slate-500">—</span>
                            ) : (
                              <span className={r.deltaAdapt >= 0 ? 'text-emerald-400' : 'text-amber-400'}>
                                {r.deltaAdapt > 0 ? `+${r.deltaAdapt}` : r.deltaAdapt}{r.suffix}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <TriLineChart
                  title="Average Vehicle Waiting Time Trajectory"
                  unit="s"
                  fixedSeries={result.series.fixed_time}
                  adaptiveSeries={result.series.nirvaha_adaptive}
                  v2iSeries={result.series.nirvaha_v2i_predictive}
                  accessor={(p) => p.avg_wait}
                />
                <TriLineChart
                  title="Queued Vehicles Trajectory Across Network"
                  unit=""
                  fixedSeries={result.series.fixed_time}
                  adaptiveSeries={result.series.nirvaha_adaptive}
                  v2iSeries={result.series.nirvaha_v2i_predictive}
                  accessor={(p) => p.queued}
                />
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
};
