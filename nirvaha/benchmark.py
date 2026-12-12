"""Scientific 3-Way Performance Benchmark: Fixed-Time vs NIRVĀHA Adaptive vs NIRVĀHA V2I Predictive."""

from __future__ import annotations

import csv
import io
from typing import Dict, Optional

from .geo import TopologyType, TrafficSide
from .models import ControllerMode, Direction, VehicleClass, WeatherCondition
from .simulation import SCENARIOS, TrafficSimulation


def run_scientific_comparison(
    scenario_id: str = "TIDAL_MORNING_RUSH",
    duration_s: float = 180.0,
    seed: int = 101,
    density_scale: float = 1.0,
    region_id: str = "GLOBAL_URBAN_2X2",
    weather: Optional[WeatherCondition] = None,
    topology_override: Optional[TopologyType] = None,
    traffic_side_override: Optional[TrafficSide] = None,
) -> Dict:
    """Execute identical traffic demand across Fixed-Time (A), NIRVĀHA Adaptive (B), and NIRVĀHA V2I Predictive (C)."""
    if scenario_id not in SCENARIOS:
        scenario_id = "TIDAL_MORNING_RUSH"
    duration_s = max(60.0, min(360.0, duration_s))

    sims: Dict[ControllerMode, TrafficSimulation] = {
        mode: TrafficSimulation(
            mode=mode,
            scenario_id=scenario_id,
            seed=seed,
            density_scale=density_scale,
            region_id=region_id,
            topology_override=topology_override,
            traffic_side_override=traffic_side_override,
            weather=weather,
        )
        for mode in (
            ControllerMode.FIXED_TIME,
            ControllerMode.NIRVAHA_ADAPTIVE,
            ControllerMode.NIRVAHA_V2I_PREDICTIVE,
        )
    }

    steps = int(round(duration_s / 0.25))
    em_dispatch_step = int(round((duration_s * 0.35) / 0.25))

    for s in range(steps):
        if s == em_dispatch_step and SCENARIOS[scenario_id].auto_emergency_at_s is None:
            for sim in sims.values():
                sim.dispatch_emergency(exit_side=Direction.EAST, emergency_class=VehicleClass.AMBULANCE)
        for sim in sims.values():
            sim.step(0.25)

    m_fixed = sims[ControllerMode.FIXED_TIME].compute_metrics()
    m_adapt = sims[ControllerMode.NIRVAHA_ADAPTIVE].compute_metrics()
    m_v2i = sims[ControllerMode.NIRVAHA_V2I_PREDICTIVE].compute_metrics()

    def pct_delta(base: float, improved: float, lower_is_better: bool = True) -> float:
        if abs(base) < 1e-6:
            return 0.0
        diff = (base - improved) / base if lower_is_better else (improved - base) / base
        return round(diff * 100.0, 1)

    deltas = {
        "avg_wait_reduction_pct": pct_delta(m_fixed["avg_wait_time_s"], m_adapt["avg_wait_time_s"], True),
        "max_queue_reduction_pct": pct_delta(m_fixed["max_queue_observed"], m_adapt["max_queue_observed"], True),
        "throughput_gain_pct": pct_delta(m_fixed["throughput_veh_per_hr"], m_adapt["throughput_veh_per_hr"], False),
        "travel_time_reduction_pct": pct_delta(m_fixed["avg_travel_time_s"], m_adapt["avg_travel_time_s"], True),
        "emergency_delay_reduction_pct": pct_delta(m_fixed["emergency_delay_s"], m_adapt["emergency_delay_s"], True),
        "ped_wait_reduction_pct": pct_delta(m_fixed["ped_avg_wait_s"], m_adapt["ped_avg_wait_s"], True),
        "v2i_avg_wait_reduction_pct": pct_delta(m_fixed["avg_wait_time_s"], m_v2i["avg_wait_time_s"], True),
        "v2i_throughput_gain_pct": pct_delta(m_fixed["throughput_veh_per_hr"], m_v2i["throughput_veh_per_hr"], False),
        "v2i_emergency_delay_reduction_pct": pct_delta(m_fixed["emergency_delay_s"], m_v2i["emergency_delay_s"], True),
    }

    return {
        "scenario_id": scenario_id,
        "scenario_name": SCENARIOS[scenario_id].name,
        "region_id": region_id,
        "duration_s": duration_s,
        "seed": seed,
        "density_scale": density_scale,
        "fixed_time": m_fixed,
        "nirvaha_adaptive": m_adapt,
        "nirvaha_v2i_predictive": m_v2i,
        "deltas": deltas,
        "series": {
            "fixed_time": sims[ControllerMode.FIXED_TIME].history,
            "nirvaha_adaptive": sims[ControllerMode.NIRVAHA_ADAPTIVE].history,
            "nirvaha_v2i_predictive": sims[ControllerMode.NIRVAHA_V2I_PREDICTIVE].history,
        },
        "decision_counts": {
            "fixed_time": len(sims[ControllerMode.FIXED_TIME].controller.decisions),
            "nirvaha_adaptive": len(sims[ControllerMode.NIRVAHA_ADAPTIVE].controller.decisions),
            "nirvaha_v2i_predictive": len(sims[ControllerMode.NIRVAHA_V2I_PREDICTIVE].controller.decisions),
        },
    }


def benchmark_to_csv(res: Dict) -> str:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Scenario", res["scenario_name"], "Region", res.get("region_id", "GLOBAL_URBAN_2X2"), "Seed", res["seed"], "Duration_s", res["duration_s"]])
    writer.writerow([])
    writer.writerow(["Metric", "Fixed_Time", "NIRVAHA_Adaptive", "NIRVAHA_V2I_Predictive"])
    keys = [
        "avg_wait_time_s",
        "avg_travel_time_s",
        "max_queue_observed",
        "throughput_veh_per_hr",
        "intersection_utilization_pct",
        "emergency_delay_s",
        "ped_avg_wait_s",
        "spillback_events",
        "ttc_warnings",
        "signal_switches_per_min",
    ]
    for k in keys:
        writer.writerow([
            k,
            res["fixed_time"].get(k, 0),
            res["nirvaha_adaptive"].get(k, 0),
            res["nirvaha_v2i_predictive"].get(k, 0),
        ])
    return buf.getvalue()
