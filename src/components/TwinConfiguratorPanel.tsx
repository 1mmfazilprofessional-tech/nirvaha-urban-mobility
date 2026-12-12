import React, { useState } from 'react';
import { Globe, MapPin, Upload, X } from 'lucide-react';
import type {
  DeploymentContext,
  RegionProfile,
  SimulationSnapshot,
  TopologyType,
  TrafficSide,
  WeatherCondition,
} from '../types';

interface TwinConfiguratorPanelProps {
  snapshot: SimulationSnapshot;
  regions: RegionProfile[];
  onClose: () => void;
  onConfigured: (snap: SimulationSnapshot) => void;
}

const SAMPLE_GEOJSON = {
  type: 'FeatureCollection',
  features: [
    { type: 'Feature', properties: { name: 'Silk Board East' }, geometry: { type: 'Point', coordinates: [77.622, 12.917] } },
    { type: 'Feature', properties: { name: 'HSR Sector 2' }, geometry: { type: 'Point', coordinates: [77.638, 12.914] } },
    { type: 'Feature', properties: { name: 'Outer Ring Arterial' }, geometry: { type: 'LineString', coordinates: [[77.615, 12.917], [77.645, 12.914]] } },
  ],
};

export const TwinConfiguratorPanel: React.FC<TwinConfiguratorPanelProps> = ({
  snapshot,
  regions,
  onClose,
  onConfigured,
}) => {
  const [regionId, setRegionId] = useState(snapshot.geography.region_id);
  const [topology, setTopology] = useState<TopologyType>(snapshot.geography.topology);
  const [trafficSide, setTrafficSide] = useState<TrafficSide>(snapshot.geography.traffic_side);
  const [lanes, setLanes] = useState<number>(snapshot.geography.lanes_per_direction);
  const [speedLimit, setSpeedLimit] = useState<number>(snapshot.geography.speed_limit_kmh);
  const [weather, setWeather] = useState<WeatherCondition>(snapshot.weather.condition);
  const [evSharePct, setEvSharePct] = useState<number>(Math.round(snapshot.metrics.zero_emission_share_pct));
  const [avSharePct, setAvSharePct] = useState<number>(10);
  const [geojsonText, setGeojsonText] = useState<string>(JSON.stringify(SAMPLE_GEOJSON, null, 2));
  const [geoStatus, setGeoStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const selectedRegion = regions.find((r) => r.id === regionId) || regions[0];

  const handleRegionSelect = (rid: string) => {
    setRegionId(rid);
    const prof = regions.find((r) => r.id === rid);
    if (prof) {
      setTopology(prof.topology);
      setTrafficSide(prof.traffic_side);
      setLanes(prof.lanes_per_direction);
      setSpeedLimit(prof.speed_limit_kmh);
    }
  };

  const applyConfiguration = async () => {
    setBusy(true);
    setGeoStatus(null);
    try {
      const res = await fetch('/api/configure', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          region_id: regionId,
          topology,
          traffic_side: trafficSide,
          lanes_per_direction: lanes,
          speed_limit_kmh: speedLimit,
          weather,
          ev_share_override: evSharePct / 100,
          av_share_override: avSharePct / 100,
          scenario_id: snapshot.scenario_id,
          mode: snapshot.mode,
          density_scale: snapshot.density_scale,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to apply configuration');
      onConfigured(data as SimulationSnapshot);
      onClose();
    } catch (err) {
      setGeoStatus((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleGeojsonImport = async () => {
    setBusy(true);
    setGeoStatus(null);
    try {
      const res = await fetch('/api/import-geojson', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          geojson: geojsonText,
          traffic_side: trafficSide,
          lanes_per_direction: lanes,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'GeoJSON import failed');
      const sum = data.geojson_summary;
      setGeoStatus(
        `Imported ${sum.road_segments_count} road segment(s), ${sum.intersection_points_count} point(s) -> Topology ${sum.inferred_topology} (${sum.estimated_span_m}m span). Context: ${sum.deployment_context}.`
      );
      onConfigured(data.snapshot as SimulationSnapshot);
    } catch (err) {
      setGeoStatus((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setGeojsonText(reader.result);
      }
    };
    reader.readAsText(file);
  };

  const deploymentLabel = (ctx: DeploymentContext) => {
    if (ctx === 'MAP_BASED_ENVIRONMENT') return 'Map-Based Simulation (Normalized GeoJSON)';
    if (ctx === 'REAL_WORLD_CONNECTED_DEPLOYMENT') return 'Connected Hardware Controller';
    return 'Synthetic Simulation Environment';
  };

  return (
    <div className="bg-[#111827] border border-slate-700/80 rounded-lg p-5 space-y-5">
      <div className="flex items-start justify-between gap-4 pb-3 border-b border-slate-800">
        <div>
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-sky-400" />
            <h3 className="font-display text-base font-semibold text-slate-100">
              Global Geography, Traffic Rules & GeoJSON Configurator
            </h3>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Active Environment: <span className="text-slate-200 font-medium">{deploymentLabel(snapshot.geography.deployment_context)}</span> · {snapshot.geography.calibration_note}
          </p>
        </div>

        <button
          onClick={onClose}
          className="p-1.5 text-slate-400 hover:text-white bg-[#0D131F] border border-slate-800 rounded"
          aria-label="Close configurator"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Regional Presets & Rule Parameters */}
        <div className="lg:col-span-7 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="space-y-1">
              <label className="text-slate-400">City / Regional Standard</label>
              <select
                value={regionId}
                onChange={(e) => handleRegionSelect(e.target.value)}
                className="w-full bg-[#0D131F] border border-slate-800 rounded px-2.5 py-2 text-slate-200"
              >
                {regions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.city} ({r.country}) — {r.traffic_side}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-slate-400">Road Network Topology</label>
              <select
                value={topology}
                onChange={(e) => setTopology(e.target.value as TopologyType)}
                className="w-full bg-[#0D131F] border border-slate-800 rounded px-2.5 py-2 font-mono text-slate-200"
              >
                <option value="GRID_2X2">2×2 Urban Grid (4 Intersections)</option>
                <option value="CORRIDOR_1X3">1×3 Arterial Corridor (3 Intersections)</option>
                <option value="SINGLE_1X1">1×1 Single Junction (1 Intersection)</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-slate-400">Drive-Side Rule</label>
              <div className="grid grid-cols-2 gap-1 p-1 bg-[#0D131F] border border-slate-800 rounded">
                <button
                  onClick={() => setTrafficSide('RHT')}
                  className={`py-1 rounded text-xs font-mono ${
                    trafficSide === 'RHT' ? 'bg-sky-600 text-white' : 'text-slate-400'
                  }`}
                >
                  RHT (US / EU)
                </button>
                <button
                  onClick={() => setTrafficSide('LHT')}
                  className={`py-1 rounded text-xs font-mono ${
                    trafficSide === 'LHT' ? 'bg-sky-600 text-white' : 'text-slate-400'
                  }`}
                >
                  LHT (IN / JP / UK)
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-slate-400">Lanes per Direction</label>
              <div className="grid grid-cols-3 gap-1 p-1 bg-[#0D131F] border border-slate-800 rounded">
                {[1, 2, 3].map((l) => (
                  <button
                    key={l}
                    onClick={() => setLanes(l)}
                    className={`py-1 rounded text-xs font-mono ${
                      lanes === l ? 'bg-sky-600 text-white' : 'text-slate-400'
                    }`}
                  >
                    {l} {l === 1 ? 'Lane' : 'Lanes'}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-slate-400">
                <span>Speed Limit</span>
                <span className="font-mono text-slate-200">{speedLimit} km/h</span>
              </div>
              <input
                type="range"
                min={30}
                max={90}
                step={5}
                value={speedLimit}
                onChange={(e) => setSpeedLimit(Number(e.target.value))}
                className="w-full accent-sky-500"
              />
            </div>

            <div className="space-y-1">
              <label className="text-slate-400">Weather Environment</label>
              <select
                value={weather}
                onChange={(e) => setWeather(e.target.value as WeatherCondition)}
                className="w-full bg-[#0D131F] border border-slate-800 rounded px-2.5 py-2 font-mono text-slate-200"
              >
                <option value="CLEAR">Clear & Dry</option>
                <option value="HEAVY_RAIN">Heavy Rain</option>
                <option value="DENSE_FOG">Dense Fog</option>
                <option value="FLOODED_ROAD">Flooded Surface</option>
              </select>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-slate-400">
                <span>EV Share Override</span>
                <span className="font-mono text-emerald-400">{evSharePct}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={65}
                step={5}
                value={evSharePct}
                onChange={(e) => setEvSharePct(Number(e.target.value))}
                className="w-full accent-emerald-500"
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-slate-400">
                <span>Autonomous V2I Share</span>
                <span className="font-mono text-sky-400">{avSharePct}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={55}
                step={5}
                value={avSharePct}
                onChange={(e) => setAvSharePct(Number(e.target.value))}
                className="w-full accent-sky-500"
              />
            </div>
          </div>

          {selectedRegion && (
            <div className="text-[11px] text-slate-400 bg-[#0D131F] border border-slate-800 rounded p-3 space-y-1">
              <div className="text-slate-200 font-medium">
                {selectedRegion.name} · {selectedRegion.emergency_protocol}
              </div>
              <div>{selectedRegion.calibration_note}</div>
            </div>
          )}

          <div className="flex items-center justify-end gap-3">
            <button
              onClick={() => void applyConfiguration()}
              disabled={busy}
              className="px-4 py-2 text-xs font-medium bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white rounded whitespace-nowrap"
            >
              {busy ? 'Rebuilding Twin...' : 'Apply Regional Config to 3D Twin'}
            </button>
          </div>
        </div>

        {/* Right: GeoJSON Map Import */}
        <div className="lg:col-span-5 bg-[#0D131F] border border-slate-800 rounded-md p-4 flex flex-col justify-between space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-200">
              <MapPin className="w-3.5 h-3.5 text-sky-400" />
              GeoJSON Road Topology Import
            </div>
            <label className="text-[11px] text-sky-400 hover:underline cursor-pointer flex items-center gap-1">
              <Upload className="w-3 h-3" />
              Upload .geojson
              <input type="file" accept=".geojson,.json" onChange={handleFileUpload} className="hidden" />
            </label>
          </div>

          <textarea
            value={geojsonText}
            onChange={(e) => setGeojsonText(e.target.value)}
            rows={7}
            className="w-full bg-[#0B0F17] border border-slate-800 rounded p-2.5 text-[11px] font-mono text-slate-300 focus:outline-none focus:border-sky-500"
            spellCheck={false}
          />

          <div className="space-y-2">
            <button
              onClick={() => void handleGeojsonImport()}
              disabled={busy}
              className="w-full py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 rounded whitespace-nowrap"
            >
              Parse GeoJSON & Load Map-Based Twin
            </button>

            {geoStatus && (
              <div className="text-[11px] font-mono text-sky-300 bg-sky-950/30 border border-sky-800/60 rounded p-2">
                {geoStatus}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
