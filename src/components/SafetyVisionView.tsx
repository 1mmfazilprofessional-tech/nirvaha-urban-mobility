import React, { useEffect, useState } from 'react';
import { RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { IntersectionSnapshot, SafetyAlertRecord, VisionAnalysis } from '../types';

interface SafetyVisionViewProps {
  alerts: SafetyAlertRecord[];
  intersections: IntersectionSnapshot[];
  selectedIntersectionId: string;
  onSelectIntersection: (id: string) => void;
  onToggleFault: (intersectionId: string, active: boolean) => Promise<void>;
  simTime: number;
}

const CONFLICT_MATRIX_ROWS = [
  { phase: 'NS_THROUGH', vehicleMovements: 'N Straight/Curb, S Straight/Curb', pedWalk: 'Blocked', conflictsWith: 'EW_THROUGH, EW_LEFT, NS_LEFT, PEDESTRIAN_ALL' },
  { phase: 'NS_LEFT', vehicleMovements: 'N Cross-Turn (Protected), S Cross-Turn (Protected)', pedWalk: 'Blocked', conflictsWith: 'NS_THROUGH, EW_THROUGH, EW_LEFT, PEDESTRIAN_ALL' },
  { phase: 'EW_THROUGH', vehicleMovements: 'E Straight/Curb, W Straight/Curb', pedWalk: 'Blocked', conflictsWith: 'NS_THROUGH, NS_LEFT, EW_LEFT, PEDESTRIAN_ALL' },
  { phase: 'EW_LEFT', vehicleMovements: 'E Cross-Turn (Protected), W Cross-Turn (Protected)', pedWalk: 'Blocked', conflictsWith: 'NS_THROUGH, NS_LEFT, EW_THROUGH, PEDESTRIAN_ALL' },
  { phase: 'PEDESTRIAN_ALL', vehicleMovements: 'All Vehicular Movements Held Red', pedWalk: 'N, E, S, W Crosswalks Active', conflictsWith: 'All Vehicular Phases (Exclusive Scramble)' },
];

export const SafetyVisionView: React.FC<SafetyVisionViewProps> = ({
  alerts,
  intersections,
  selectedIntersectionId,
  onSelectIntersection,
  onToggleFault,
  simTime,
}) => {
  const [vision, setVision] = useState<VisionAnalysis | null>(null);
  const [loadingVision, setLoadingVision] = useState(false);
  const [providerId, setProviderId] = useState<string>('classical_cv');
  const [endpointUrl, setEndpointUrl] = useState<string>('');

  const activeInst = intersections.find((i) => i.id === selectedIntersectionId) ?? intersections[0];

  const fetchVision = async (iid: string) => {
    setLoadingVision(true);
    try {
      const res = await fetch(`/api/vision?intersection_id=${encodeURIComponent(iid)}`);
      if (res.ok) {
        const data = (await res.json()) as VisionAnalysis;
        setVision(data);
      }
    } finally {
      setLoadingVision(false);
    }
  };

  const handleProviderSwitch = async (nextId: string) => {
    setProviderId(nextId);
    setLoadingVision(true);
    try {
      const res = await fetch('/api/perception/provider', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider_id: nextId,
          endpoint_url: endpointUrl || undefined,
          intersection_id: selectedIntersectionId,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { analysis: VisionAnalysis };
        setVision(data.analysis);
      }
    } finally {
      setLoadingVision(false);
    }
  };

  useEffect(() => {
    void fetchVision(selectedIntersectionId);
  }, [selectedIntersectionId, Math.floor(simTime / 2)]);

  return (
    <div className="space-y-6">
      {/* Section 1: Modular Perception Adapters & Privacy Governance */}
      <div className="bg-[#111827] border border-slate-800/90 rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-slate-800/80">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-100">
              Modular Vehicle Intelligence & Perception Pipeline
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Interchangeable adapter interface with deterministic Classical CV fallback, zero plate storage, and strict separation of camera detections vs simulated telemetry.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={providerId}
              onChange={(e) => void handleProviderSwitch(e.target.value)}
              className="bg-[#0D131F] border border-slate-800 rounded px-2.5 py-1.5 text-xs font-mono text-slate-200"
            >
              <option value="classical_cv">Classical CV (Local Deterministic)</option>
              <option value="local_yolo_rest">Local Vision REST Adapter</option>
              <option value="cloud_vision_rest">Cloud Vision REST Adapter</option>
            </select>

            {providerId !== 'classical_cv' && (
              <input
                type="text"
                placeholder="Optional REST endpoint URL"
                value={endpointUrl}
                onChange={(e) => setEndpointUrl(e.target.value)}
                onBlur={() => void handleProviderSwitch(providerId)}
                className="w-52 bg-[#0D131F] border border-slate-800 rounded px-2.5 py-1.5 text-xs font-mono text-slate-200"
              />
            )}

            <button
              onClick={() => void fetchVision(selectedIntersectionId)}
              className="px-3 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 rounded border border-slate-700 flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingVision ? 'animate-spin' : ''}`} />
              Analyze Frame
            </button>
          </div>
        </div>

        {vision?.fallback_used && vision.fallback_reason && (
          <div className="text-xs font-mono text-amber-300 bg-amber-950/30 border border-amber-800/60 rounded px-3 py-2">
            Adapter Notice: {vision.fallback_reason}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch pt-1">
          <div className="lg:col-span-5 flex flex-col justify-between space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {intersections.map((inst) => (
                  <button
                    key={inst.id}
                    onClick={() => onSelectIntersection(inst.id)}
                    className={`px-3 py-1 text-xs font-mono rounded transition-colors whitespace-nowrap shrink-0 ${
                      selectedIntersectionId === inst.id
                        ? 'bg-sky-600 text-white'
                        : 'bg-[#0D131F] text-slate-400 border border-slate-800 hover:text-slate-200'
                    }`}
                  >
                    Node {inst.id}
                  </button>
                ))}
              </div>

              {activeInst && (
                <button
                  onClick={() => void onToggleFault(activeInst.id, !activeInst.signal_fault_flash)}
                  className={`px-2.5 py-1 text-xs font-mono rounded border flex items-center gap-1 whitespace-nowrap shrink-0 ${
                    activeInst.signal_fault_flash
                      ? 'bg-amber-950/50 border-amber-600 text-amber-300'
                      : 'bg-[#0D131F] border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  {activeInst.signal_fault_flash ? `Restore ${activeInst.id}` : `Fault ${activeInst.id}`}
                </button>
              )}
            </div>

            <div className="flex flex-col items-center justify-center bg-[#0B0F17] border border-slate-800 rounded p-3">
              {vision?.frame_data_url ? (
                <img
                  src={vision.frame_data_url}
                  alt={`Perception ROI detection frame at ${vision.intersection_id}`}
                  className="w-60 h-60 object-contain rounded border border-slate-800"
                />
              ) : (
                <div className="w-60 h-60 flex items-center justify-center text-xs text-slate-500 font-mono">
                  Generating frame...
                </div>
              )}
              <div className="mt-3 w-full flex items-center justify-between text-[11px] font-mono text-slate-400">
                <span>Green: Contours</span>
                <span>Amber: Approach ROIs</span>
                <span>Sky: Motion Vectors</span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 flex flex-col justify-between space-y-4">
            {vision && (
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-4 pb-3 border-b border-slate-800/70">
                  <div>
                    <div className="text-xs text-slate-400">Camera Contour Detections</div>
                    <div className="text-2xl font-mono tabular-nums font-semibold text-emerald-400 mt-1">
                      {vision.cv_detected_total}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-400">Sim Ground Truth</div>
                    <div className="text-2xl font-mono tabular-nums font-semibold text-slate-100 mt-1">
                      {vision.ground_truth_total}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-400">Optical Flow Vectors</div>
                    <div className="text-2xl font-mono tabular-nums font-semibold text-sky-400 mt-1">
                      {vision.active_motion_vectors}
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-slate-300">
                    <span>Directional ROI Occupancy ({vision.source_classification})</span>
                    <span className="font-mono text-[11px] text-slate-400">
                      Plate Redaction: {vision.privacy_policy?.plate_redaction_enforced ? 'Enforced' : 'Off'} · Retention: {vision.privacy_policy?.retention_hours ?? 0}h
                    </span>
                  </div>
                  {(['N', 'E', 'S', 'W'] as const).map((dir) => {
                    const cvCnt = vision.cv_roi_counts[dir] ?? 0;
                    const gtCnt = vision.ground_truth_roi_counts[dir] ?? 0;
                    const occPct = Math.min(100, Math.round((vision.roi_pixel_occupancy[dir] ?? 0) * 100));
                    return (
                      <div key={dir} className="grid grid-cols-12 items-center gap-3 text-xs">
                        <div className="col-span-2 font-mono text-slate-300">Approach {dir}</div>
                        <div className="col-span-6 h-2 bg-slate-800 rounded overflow-hidden">
                          <div
                            className="h-full bg-sky-500 transition-all duration-200"
                            style={{ width: `${occPct}%` }}
                          />
                        </div>
                        <div className="col-span-4 text-right font-mono tabular-nums text-slate-300">
                          CV {cvCnt} / GT {gtCnt} · {occPct}% px
                        </div>
                      </div>
                    );
                  })}
                </div>

                {vision.anonymized_tracks_sample && vision.anonymized_tracks_sample.length > 0 && (
                  <div className="border border-slate-800/80 rounded overflow-hidden">
                    <div className="bg-[#0D131F] px-3 py-1.5 text-[11px] font-mono text-slate-400 border-b border-slate-800 flex justify-between">
                      <span>Anonymized Simulated Telemetry Sample (SIMULATED_GROUND_TRUTH)</span>
                      <span>SHA-256 Ephemeral Track IDs</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-800/70 text-[11px] font-mono">
                      {vision.anonymized_tracks_sample.slice(0, 4).map((trk) => (
                        <div key={trk.track_id} className="p-2 space-y-0.5">
                          <div className="text-sky-400">{trk.track_id}</div>
                          <div className="text-slate-200 truncate">{trk.class}</div>
                          <div className="text-slate-400">L{trk.lane} · {trk.speed_kmh} km/h</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="pt-2 border-t border-slate-800/70 text-xs text-slate-400">
              Pipeline: {vision?.algorithm ?? 'Running-Average Background Subtraction + Morphological Dilation + BFS Contours'}. Signal safety invariants remain strictly deterministic regardless of perception adapter.
            </div>
          </div>
        </div>
      </div>

      {/* Section 2: Deterministic Road Safety Alerts */}
      <div className="bg-[#111827] border border-slate-800/90 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800/80 flex items-center justify-between">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-100">
              Road Safety & Conflict Monitor
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Distinguishes simulated TTC / spillback risk indicators from verified lane incidents and safety interlocks.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-400 tabular-nums">
            {alerts.length} recent events
          </span>
        </div>

        {alerts.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">
            No active safety alerts or TTC proximity warnings at current density.
          </div>
        ) : (
          <div className="overflow-x-auto max-h-72 overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#0D131F] border-b border-slate-800 text-[11px] font-mono text-slate-400">
                  <th className="py-2 px-3">Time</th>
                  <th className="py-2 px-3">Severity</th>
                  <th className="py-2 px-3">Classification</th>
                  <th className="py-2 px-3">Node / Link</th>
                  <th className="py-2 px-3">TTC</th>
                  <th className="py-2 px-3">Observation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {alerts.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-800/30">
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-300 whitespace-nowrap">
                      {a.timestamp.toFixed(1)}s
                    </td>
                    <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                      <span
                        className={
                          a.severity === 'CRITICAL'
                            ? 'text-red-400 font-semibold'
                            : a.severity === 'WARNING'
                              ? 'text-amber-400 font-semibold'
                              : 'text-sky-400'
                        }
                      >
                        {a.severity}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-300 whitespace-nowrap">
                      {a.classification}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-400 whitespace-nowrap">
                      {a.intersection_id} · {a.link_id}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-300 whitespace-nowrap">
                      {a.ttc_seconds !== null ? `${a.ttc_seconds.toFixed(2)}s` : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-slate-300">{a.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Section 3: Explicit Signal Conflict Matrix */}
      <div className="bg-[#111827] border border-slate-800/90 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800/80 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <h3 className="font-display text-base font-semibold text-slate-100">
              Verified Signal Conflict Matrix & Timing Interlocks
            </h3>
          </div>
          <span className="text-xs font-mono text-slate-400">
            Min Green 8s · Yellow 3s+ · All-Red Box-Clear 2s+ · Max Green 42s
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#0D131F] border-b border-slate-800 text-[11px] font-mono text-slate-400">
                <th className="py-2 px-3">Signal Phase</th>
                <th className="py-2 px-3">Permitted Vehicular Movements</th>
                <th className="py-2 px-3">Pedestrian State</th>
                <th className="py-2 px-3">Mutually Exclusive Conflicts (Hard-Locked Red)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {CONFLICT_MATRIX_ROWS.map((row) => (
                <tr key={row.phase}>
                  <td className="py-2.5 px-3 font-mono font-semibold text-emerald-400 whitespace-nowrap">
                    {row.phase}
                  </td>
                  <td className="py-2.5 px-3 text-slate-200">{row.vehicleMovements}</td>
                  <td className="py-2.5 px-3 font-mono text-slate-400 whitespace-nowrap">{row.pedWalk}</td>
                  <td className="py-2.5 px-3 font-mono text-slate-400">{row.conflictsWith}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
