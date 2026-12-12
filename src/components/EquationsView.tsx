import React from 'react';

export const EquationsView: React.FC = () => {
  return (
    <div className="space-y-6 max-w-5xl">
      <div className="pb-3 border-b border-slate-800/80">
        <h2 className="font-display text-lg font-semibold text-slate-100">
          Deterministic Mathematical Formulations
        </h2>
        <p className="text-xs text-slate-400 mt-1">
          NIRVĀHA executes explicit analytical traffic-flow, optimization, and safety equations with zero machine learning or stochastic signal decisions.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="bg-[#111827] border border-slate-800/90 rounded-lg p-5 space-y-2.5">
          <h3 className="font-display text-sm font-semibold text-sky-400">
            01. Max-Pressure & Spillback Prevention
          </h3>
          <pre className="font-mono text-xs text-slate-200 bg-[#0B0F17] p-3 rounded border border-slate-800 overflow-x-auto">
{`P(p, t) = Σ [ Q_pcu(in, t) - γ · S_down(out, t) ]
γ = 0.65 (downstream storage occupancy penalty)`}
          </pre>
          <p className="text-xs text-slate-400 leading-relaxed">
            Inbound queues are weighted by Passenger Car Units (Motorcycle 0.5, Car 1.0, Bus 2.2, Truck 2.5) and attenuated when downstream internal links exceed 85% storage capacity.
          </p>
        </div>

        <div className="bg-[#111827] border border-slate-800/90 rounded-lg p-5 space-y-2.5">
          <h3 className="font-display text-sm font-semibold text-emerald-400">
            02. Weighted Fair Waiting-Time Accumulation
          </h3>
          <pre className="font-mono text-xs text-slate-200 bg-[#0B0F17] p-3 rounded border border-slate-800 overflow-x-auto">
{`W_acc(p, t) = Σ w_class(v) · (1 + τ_wait(v)/25) · (τ_wait(v)/5)
U(p, t) = P(p, t) + 0.35 · W_acc(p, t) + κ · C_coord(p, t)`}
          </pre>
          <p className="text-xs text-slate-400 leading-relaxed">
            Super-linear waiting-time escalation guarantees starvation prevention for minor turning movements, while upstream green discharges emit green-wave arrival bonuses (C_coord).
          </p>
        </div>

        <div className="bg-[#111827] border border-slate-800/90 rounded-lg p-5 space-y-2.5">
          <h3 className="font-display text-sm font-semibold text-amber-400">
            03. Intelligent Driver Model (IDM) Kinematics
          </h3>
          <pre className="font-mono text-xs text-slate-200 bg-[#0B0F17] p-3 rounded border border-slate-800 overflow-x-auto">
{`a = a_max · [ 1 - (v / v_0)^4 - (s*(v, Δv) / s)^2 ]
s* = s_0 + v·T + (v·Δv) / (2 · √(a_max · b))`}
          </pre>
          <p className="text-xs text-slate-400 leading-relaxed">
            Enforces smooth acceleration, comfortable braking (b), safe time headway (T = 1.45s), stop-line adherence, and physical anti-overlap clamping across all 4 intersections.
          </p>
        </div>

        <div className="bg-[#111827] border border-slate-800/90 rounded-lg p-5 space-y-2.5">
          <h3 className="font-display text-sm font-semibold text-red-400">
            04. Time-to-Collision (TTC) & Box Interlock
          </h3>
          <pre className="font-mono text-xs text-slate-200 bg-[#0B0F17] p-3 rounded border border-slate-800 overflow-x-auto">
{`TTC = (s_lead - L_lead - s_follow) / (v_follow - v_lead)
Switch Lock: elapsed_all_red ≥ 2.0s  AND  box_occupancy == 0`}
          </pre>
          <p className="text-xs text-slate-400 leading-relaxed">
            Safety monitor computes instantaneous TTC for closing vehicle pairs (&lt;2.2s warning, &lt;1.3s critical) and locks all conflicting greens until the intersection box is physically empty.
          </p>
        </div>
      </div>
    </div>
  );
};
