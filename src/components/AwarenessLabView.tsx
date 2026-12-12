import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Compass, ShieldAlert } from 'lucide-react';
import type { WeatherCondition } from '../types';

export type AudiencePerspective =
  | 'public'
  | 'students'
  | 'researchers'
  | 'planners'
  | 'operators';

interface AwarenessLabViewProps {
  onLaunchScenario: (opts: {
    scenario_id: string;
    region_id?: string;
    weather?: WeatherCondition;
    mode?: 'FIXED_TIME' | 'NIRVAHA_ADAPTIVE' | 'NIRVAHA_V2I_PREDICTIVE';
  }) => Promise<void>;
}

const PERSPECTIVES: Array<{ id: AudiencePerspective; label: string; summary: string }> = [
  {
    id: 'public',
    label: 'General Public',
    summary:
      'Everyday road users: why wet pavement, distracted reaction delays, truck blind spots, and red-light running create deadly stopping gaps.',
  },
  {
    id: 'students',
    label: 'Students',
    summary:
      'Interactive physics breakdown of quadratic kinetic energy (v^2), friction coefficients, reaction lag, and pedestrian signal clearance math.',
  },
  {
    id: 'researchers',
    label: 'Traffic Researchers',
    summary:
      'IDM kinematic braking calibration, Time-to-Collision (TTC) thresholds, Max-Pressure queue stability, and V2I headway compression.',
  },
  {
    id: 'planners',
    label: 'Urban Planners',
    summary:
      'Street geometry trade-offs: exclusive pedestrian scrambles, 30 km/h school zones, cycle lane separation, and transit signal priority.',
  },
  {
    id: 'operators',
    label: 'Traffic Operators',
    summary:
      'Field incident triage, cabinet caution-flash failovers, wet-weather yellow extensions, and multi-node emergency corridor preemption.',
  },
];

const WEATHER_MU: Record<WeatherCondition, { label: string; mu: number; vis: string }> = {
  CLEAR: { label: 'Clear & Dry Asphalt', mu: 0.78, vis: '400m sightline' },
  HEAVY_RAIN: { label: 'Heavy Rain (Wet Pavement)', mu: 0.52, vis: '110m sightline' },
  DENSE_FOG: { label: 'Dense Fog (Mist)', mu: 0.65, vis: '45m sightline' },
  FLOODED_ROAD: { label: 'Flooded Surface (Hydroplane)', mu: 0.38, vis: '95m sightline' },
};

const SAFETY_MODULES = [
  {
    id: 'weather_stopping',
    title: 'Weather Traction & Hydroplaning Margin',
    metric: '+45% to +105% stopping distance in rain or standing water',
    explanation: {
      public: 'Rain lifts road oils and cuts tire grip sharply. Even at city speeds, a wet road turns a routine stop into a rear-end collision.',
      students: 'Braking distance scales with 1/μ. Dropping tire-road friction μ from 0.78 to 0.38 more than doubles the braking path.',
      researchers: 'NIRVĀHA scales IDM deceleration b_eff = b * friction_factor and extends yellow clearance by +0.6s in wet/flood states.',
      planners: 'Stormwater drainage, permeable asphalt, and wet-weather variable speed limits cut intersection run-red frequency.',
      operators: 'Enable HEAVY_RAIN or FLOODED_ROAD weather physics to monitor extended queue tails and yellow-clearance utilization.',
    },
    launch: { scenario_id: 'PRESENT_RUSH_RAIN', weather: 'HEAVY_RAIN' as WeatherCondition },
    launchLabel: 'Launch Monsoon Rush Twin',
  },
  {
    id: 'school_zone',
    title: 'School-Zone 30 km/h Speed & Crosswalk Protection',
    metric: 'Halving speed from 50 to 30 km/h reduces kinetic energy by 64%',
    explanation: {
      public: 'A child stepping out near a school bus cannot be seen behind tall vehicles; 30 km/h gives drivers time to stop safely.',
      students: 'Kinetic energy E = 1/2 m v^2. Lowering speed from 50 km/h to 30 km/h cuts impact energy by (1 - 900/2500) = 64%.',
      researchers: 'School-zone profile caps v_0 at 30 km/h, boosts pedestrian arrival weights, and enforces exclusive pedestrian scramble phases.',
      planners: 'Curb extensions, flashing beacons, and dedicated school-bus bays protect vulnerable road users during drop-off peaks.',
      operators: 'Activate School Zone Peak to verify pedestrian wait bounds and bus priority timing without starving arterial flow.',
    },
    launch: { scenario_id: 'SCHOOL_ZONE_PEAK', region_id: 'SCHOOL_ZONE_JUNCTION', weather: 'CLEAR' as WeatherCondition },
    launchLabel: 'Launch School Zone Twin',
  },
  {
    id: 'emergency_yield',
    title: 'Emergency Corridor & Clear-Box Yielding',
    metric: 'All-Red clearance holds >=2s until intersection box occupancy = 0',
    explanation: {
      public: 'Never dash into an intersection on stale yellow or freeze inside the box when sirens approach—keep the forward lane clear.',
      students: 'Lookahead preemption plans a Dijkstra shortest path and clears downstream queues before the ambulance reaches the stop line.',
      researchers: 'Emergency lookahead coordinates phases sequentially without violating minimum green (4s emergency floor) or conflict locks.',
      planners: 'Multi-lane arterials with clear median lanes allow heavy fire engines to bypass queued commuter traffic.',
      operators: 'Inspect how NIRVĀHA clears downstream blockages before switching the emergency corridor green.',
    },
    launch: { scenario_id: 'EMERGENCY_CORRIDOR', weather: 'CLEAR' as WeatherCondition },
    launchLabel: 'Launch Emergency Corridor',
  },
  {
    id: 'signal_fault',
    title: 'Intersection Signal Fault & Degraded Failover',
    metric: 'Automatic caution-flash detection and reduced conflict entry',
    explanation: {
      public: 'When traffic lights go dark or flash amber, treat the junction with caution, make eye contact with pedestrians, and yield.',
      students: 'Control systems must fail safely: an intersection cabinet fault triggers deterministic alerts and speed-capped caution entry.',
      researchers: 'Faulted nodes bypass dynamic green optimization, emit INTERSECTION_FAULT interlock alerts, and enforce conservative headway.',
      planners: 'Battery backup UPS cabinets and V2I intersection health beacons prevent multi-corridor gridlock during power outages.',
      operators: 'Test cabinet outage recovery on node I2 while neighboring signals absorb displaced arterial demand.',
    },
    launch: { scenario_id: 'FLOODED_SIGNAL_FAULT', weather: 'FLOODED_ROAD' as WeatherCondition },
    launchLabel: 'Launch Signal Fault Twin',
  },
  {
    id: 'v2i_future',
    title: '2035 EV / AV & V2I Connected Platoons',
    metric: 'Tighter V2I reaction headway (1.05s) + Transit Signal Priority',
    explanation: {
      public: 'Connected vehicles and electric buses coordinate smoothly with green waves—reducing sudden braking and tailpipe emissions.',
      students: 'Autonomous V2I vehicles eliminate human perception lag (~1.2s -> 0.4s), shrinking safe following gaps without lowering safety.',
      researchers: 'NIRVAHA_V2I_PREDICTIVE combines upstream arrival anticipation with transit priority while preserving 100% hard conflict locks.',
      planners: 'High EV/AV corridors pair well with protected cycle lanes and zero-emission city bus priority.',
      operators: 'Benchmark Fixed-Time vs Adaptive vs V2I Predictive on the 2035 scenario to measure throughput and wait gains.',
    },
    launch: {
      scenario_id: 'FUTURE_EV_AV_V2I_2035',
      weather: 'CLEAR' as WeatherCondition,
      mode: 'NIRVAHA_V2I_PREDICTIVE' as const,
    },
    launchLabel: 'Launch 2035 V2I Corridor',
  },
];

export const AwarenessLabView: React.FC<AwarenessLabViewProps> = ({ onLaunchScenario }) => {
  const [perspective, setPerspective] = useState<AudiencePerspective>('public');
  const [speedKmh, setSpeedKmh] = useState<number>(50);
  const [weather, setWeather] = useState<WeatherCondition>('HEAVY_RAIN');
  const [reactionS, setReactionS] = useState<number>(1.3);
  const [gapM, setGapM] = useState<number>(36);
  const [launchingId, setLaunchingId] = useState<string | null>(null);

  const calc = useMemo(() => {
    const v = speedKmh / 3.6;
    const mu = WEATHER_MU[weather].mu;
    const g = 9.81;
    const reactionDist = v * reactionS;
    const brakingDist = (v * v) / (2 * mu * g);
    const totalDist = reactionDist + brakingDist;
    const margin = gapM - totalDist;
    const ttc = gapM / Math.max(0.5, v);
    const status = margin >= 8 ? 'SAFE' : margin >= 0 ? 'CAUTION' : 'CRITICAL';
    return { v, mu, reactionDist, brakingDist, totalDist, margin, ttc, status };
  }, [speedKmh, weather, reactionS, gapM]);

  const activePersp = PERSPECTIVES.find((p) => p.id === perspective)!;

  const handleLaunch = async (mod: (typeof SAFETY_MODULES)[number]) => {
    setLaunchingId(mod.id);
    try {
      await onLaunchScenario(mod.launch);
    } finally {
      setLaunchingId(null);
    }
  };

  // Scale bar widths cleanly out of 100m display track
  const trackMax = Math.max(100, gapM + 10, calc.totalDist + 10);
  const reactPct = Math.min(100, (calc.reactionDist / trackMax) * 100);
  const brakePct = Math.min(100 - reactPct, (calc.brakingDist / trackMax) * 100);
  const gapPct = Math.min(100, (gapM / trackMax) * 100);

  return (
    <div className="space-y-6">
      {/* Perspective Selector Header */}
      <div className="bg-[#111827] border border-slate-800/90 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-100">
              Road Safety Intelligence & Public Awareness Lab
            </h2>
            <p className="text-xs text-slate-400 mt-1 max-w-3xl">
              {activePersp.summary}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#0D131F] border border-slate-800 rounded-md">
            {PERSPECTIVES.map((p) => (
              <button
                key={p.id}
                onClick={() => setPerspective(p.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  perspective === p.id
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Interactive Physics Stopping-Distance & Blind-Spot Lab */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-7 bg-[#111827] border border-slate-800/90 rounded-lg p-5 flex flex-col justify-between space-y-5">
          <div className="flex items-center justify-between pb-3 border-b border-slate-800/80">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-100">
                Interactive Stopping Distance & Following Gap Simulator
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Physics model: d_total = v·t_reaction + v² / (2·μ·g)
              </p>
            </div>
            <div className="flex items-center gap-1.5 text-xs font-mono">
              {calc.status === 'SAFE' ? (
                <span className="text-emerald-400 flex items-center gap-1 font-semibold">
                  <CheckCircle2 className="w-4 h-4" /> SAFE MARGIN
                </span>
              ) : calc.status === 'CAUTION' ? (
                <span className="text-amber-400 flex items-center gap-1 font-semibold">
                  <AlertTriangle className="w-4 h-4" /> TIGHT MARGIN
                </span>
              ) : (
                <span className="text-red-400 flex items-center gap-1 font-semibold">
                  <ShieldAlert className="w-4 h-4" /> COLLISION RISK
                </span>
              )}
            </div>
          </div>

          {/* Interactive SVG Track Visualizer */}
          <div className="bg-[#0B0F17] border border-slate-800 rounded-md p-4 space-y-3">
            <div className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-300">
              <span>Stopping Path: {calc.totalDist.toFixed(1)} m</span>
              <span>Available Gap: {gapM.toFixed(0)} m</span>
              <span className={calc.margin >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                Clearance: {calc.margin >= 0 ? `+${calc.margin.toFixed(1)} m` : `${calc.margin.toFixed(1)} m`}
              </span>
            </div>

            <div className="relative h-12 bg-[#161E2E] border border-slate-800 rounded overflow-hidden">
              {/* Reaction Distance Segment */}
              <div
                className="absolute top-2 bottom-2 left-0 bg-amber-500/75 transition-all duration-150 flex items-center justify-center text-[10px] font-mono text-slate-950 font-semibold overflow-hidden"
                style={{ width: `${reactPct}%` }}
              >
                {reactPct > 14 ? `React ${calc.reactionDist.toFixed(1)}m` : ''}
              </div>
              {/* Braking Distance Segment */}
              <div
                className="absolute top-2 bottom-2 bg-sky-500/80 transition-all duration-150 flex items-center justify-center text-[10px] font-mono text-slate-950 font-semibold overflow-hidden"
                style={{ left: `${reactPct}%`, width: `${brakePct}%` }}
              >
                {brakePct > 16 ? `Brake ${calc.brakingDist.toFixed(1)}m` : ''}
              </div>
              {/* Obstacle / Crosswalk Line */}
              <div
                className="absolute top-0 bottom-0 w-1 bg-red-500 transition-all duration-150"
                style={{ left: `calc(${gapPct}% - 2px)` }}
                title="Obstacle / Crosswalk Stop Line"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between text-[11px] font-mono text-slate-400 gap-2">
              <span>Amber: Driver Reaction Lag ({calc.reactionDist.toFixed(1)}m)</span>
              <span>Sky: Tire Friction Braking ({calc.brakingDist.toFixed(1)}m @ μ={calc.mu})</span>
              <span>Red Line: Hazard / Crosswalk ({gapM}m)</span>
            </div>
          </div>

          {/* Parameter Sliders */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-300">Vehicle Speed</span>
                <span className="font-mono tabular-nums text-sky-400">{speedKmh} km/h ({calc.v.toFixed(1)} m/s)</span>
              </div>
              <input
                type="range"
                min={20}
                max={100}
                step={5}
                value={speedKmh}
                onChange={(e) => setSpeedKmh(Number(e.target.value))}
                className="w-full accent-sky-500 cursor-pointer"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-300">Driver Reaction Time</span>
                <span className="font-mono tabular-nums text-amber-400">
                  {reactionS.toFixed(1)} s {reactionS >= 1.8 ? '(Distracted)' : reactionS <= 0.9 ? '(V2I / Alert)' : '(Typical)'}
                </span>
              </div>
              <input
                type="range"
                min={0.5}
                max={2.4}
                step={0.1}
                value={reactionS}
                onChange={(e) => setReactionS(Number(e.target.value))}
                className="w-full accent-amber-500 cursor-pointer"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-300">Following / Sight Gap</span>
                <span className="font-mono tabular-nums text-slate-200">{gapM} m (TTC {calc.ttc.toFixed(1)}s)</span>
              </div>
              <input
                type="range"
                min={10}
                max={90}
                step={2}
                value={gapM}
                onChange={(e) => setGapM(Number(e.target.value))}
                className="w-full accent-emerald-500 cursor-pointer"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-slate-300 block">Surface & Weather State</label>
              <select
                value={weather}
                onChange={(e) => setWeather(e.target.value as WeatherCondition)}
                className="w-full bg-[#0D131F] border border-slate-800 rounded px-2.5 py-1.5 font-mono text-xs text-slate-200"
              >
                {Object.entries(WEATHER_MU).map(([k, info]) => (
                  <option key={k} value={k}>
                    {info.label} (μ={info.mu})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Heavy Truck Blind Spots & Vulnerable Road User Geometry */}
        <div className="lg:col-span-5 bg-[#111827] border border-slate-800/90 rounded-lg p-5 flex flex-col justify-between space-y-4">
          <div className="pb-3 border-b border-slate-800/80">
            <h3 className="font-display text-base font-semibold text-slate-100">
              Heavy Vehicle Blind Zones & Crosswalk Safety
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Why cyclists, motorcycles, and pedestrians disappear around turning trucks and buses
            </p>
          </div>

          <svg viewBox="0 0 360 190" className="w-full h-44 bg-[#0B0F17] border border-slate-800 rounded">
            {/* Blind Zone Cones */}
            <polygon points="245,70 335,42 335,148 245,120" fill="rgba(239,68,68,0.22)" stroke="rgba(239,68,68,0.55)" strokeDasharray="3 3" />
            <polygon points="105,72 25,48 25,142 105,118" fill="rgba(239,68,68,0.22)" stroke="rgba(239,68,68,0.55)" strokeDasharray="3 3" />
            <polygon points="130,122 255,122 285,175 110,175" fill="rgba(245,158,11,0.22)" stroke="rgba(245,158,11,0.55)" strokeDasharray="3 3" />
            <polygon points="130,68 235,68 250,25 120,25" fill="rgba(245,158,11,0.16)" stroke="rgba(245,158,11,0.4)" strokeDasharray="3 3" />

            {/* Truck Silhouette */}
            <rect x="108" y="72" width="102" height="46" rx="3" fill="#64748B" stroke="#CBD5E1" strokeWidth="1" />
            <rect x="214" y="75" width="32" height="40" rx="3" fill="#334155" stroke="#CBD5E1" strokeWidth="1" />

            <text x="158" y="99" textAnchor="middle" fill="#F8FAFC" fontSize="10" fontFamily="JetBrains Mono">HEAVY TRUCK</text>
            <text x="292" y="98" textAnchor="middle" fill="#FCA5A5" fontSize="9" fontFamily="JetBrains Mono">Front 6m Blind</text>
            <text x="64" y="98" textAnchor="middle" fill="#FCA5A5" fontSize="9" fontFamily="JetBrains Mono">Rear 12m Blind</text>
            <text x="195" y="156" textAnchor="middle" fill="#FCD34D" fontSize="9" fontFamily="JetBrains Mono">Wide Side Turning No-Zone</text>
            <text x="185" y="47" textAnchor="middle" fill="#FCD34D" fontSize="9" fontFamily="JetBrains Mono">Cab Shoulder Blind Spot</text>
          </svg>

          <div className="space-y-2 text-xs text-slate-300">
            <div className="flex justify-between py-1.5 border-b border-slate-800/70">
              <span>Seatbelts & Airbags</span>
              <span className="font-mono text-slate-400">~45–50% fatal injury reduction</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-800/70">
              <span>Certified Motorcycle Helmets</span>
              <span className="font-mono text-slate-400">~69% severe head trauma reduction</span>
            </div>
            <div className="flex justify-between py-1.5">
              <span>All-Red Box Clearance (NIRVĀHA)</span>
              <span className="font-mono text-emerald-400">Enforces 0 box occupancy before switch</span>
            </div>
          </div>
        </div>
      </div>

      {/* Topic Grid with Live Twin Scenario Launchers */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {SAFETY_MODULES.map((mod) => (
          <div
            key={mod.id}
            className="bg-[#111827] border border-slate-800/90 rounded-lg p-4 flex flex-col justify-between space-y-3"
          >
            <div className="space-y-2">
              <div className="font-display text-sm font-semibold text-slate-100">{mod.title}</div>
              <div className="text-[11px] font-mono text-sky-400">{mod.metric}</div>
              <p className="text-xs text-slate-300 leading-relaxed">{mod.explanation[perspective]}</p>
            </div>

            <button
              onClick={() => void handleLaunch(mod)}
              disabled={launchingId === mod.id}
              className="w-full py-2 px-3 text-xs font-medium bg-[#0D131F] hover:bg-sky-600 text-slate-200 hover:text-white border border-slate-800 hover:border-sky-500 rounded transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Compass className="w-3.5 h-3.5" />
              {launchingId === mod.id ? 'Configuring Live Twin...' : mod.launchLabel}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};
