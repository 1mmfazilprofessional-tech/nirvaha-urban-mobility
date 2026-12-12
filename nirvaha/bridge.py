"""JSON-lines IPC Bridge for real-time Node/Express -> Python Engine execution."""

from __future__ import annotations

import json
import sys
import uuid
from typing import Any, Dict, List, Optional

from .benchmark import benchmark_to_csv, run_scientific_comparison
from .database import TelemetryDatabase
from .geo import (
    DeploymentContext,
    REGION_PROFILES,
    TopologyType,
    TrafficSide,
    parse_geojson_to_topology,
)
from .models import ControllerMode, Direction, VehicleClass, WeatherCondition
from .perception import PerceptionPipelineManager
from .simulation import SCENARIOS, TrafficSimulation


class BridgeRuntime:
    def __init__(self) -> None:
        self.sim = TrafficSimulation(
            mode=ControllerMode.NIRVAHA_ADAPTIVE,
            scenario_id="BALANCED_URBAN",
            seed=42,
            density_scale=1.0,
        )
        self.perception = PerceptionPipelineManager()
        self.db = TelemetryDatabase()
        self.run_id = uuid.uuid4().hex[:8]
        self._logged_dec_ids = 0
        self._logged_alert_ids = 0
        self._last_benchmark: Optional[Dict[str, Any]] = None
        for _ in range(32):
            self.sim.step(0.25)

    def _flush_new_logs(self) -> None:
        new_decs = [
            {
                "timestamp": d.timestamp,
                "intersection_id": d.intersection_id,
                "prev_phase": d.prev_phase,
                "selected_phase": d.selected_phase,
                "trigger_type": d.trigger_type,
                "pressure_scores": d.pressure_scores,
                "reason": d.reason,
            }
            for d in self.sim.controller.decisions
            if d.id > self._logged_dec_ids
        ]
        if new_decs:
            self._logged_dec_ids = self.sim.controller.decisions[-1].id
            self.db.log_decisions(self.run_id, new_decs)

        new_alerts = [
            {
                "timestamp": a.timestamp,
                "intersection_id": a.intersection_id,
                "link_id": a.link_id,
                "severity": a.severity.value,
                "category": a.category.value,
                "classification": a.classification,
                "ttc_seconds": a.ttc_seconds,
                "message": a.message,
            }
            for a in self.sim.safety.recent_alerts
            if a.id > self._logged_alert_ids
        ]
        if new_alerts:
            self._logged_alert_ids = self.sim.safety.recent_alerts[-1].id
            self.db.log_alerts(self.run_id, new_alerts)

    def _snapshot_with_db(self) -> Dict[str, Any]:
        snap = self.sim.get_snapshot()
        snap["db_summary"] = self.db.get_summary_counts()
        return snap

    def _rebuild_simulation(
        self,
        *,
        mode: ControllerMode,
        scenario_id: str,
        seed: int,
        density_scale: float,
        region_id: str,
        topology_override: Optional[TopologyType] = None,
        traffic_side_override: Optional[TrafficSide] = None,
        lanes_override: Optional[int] = None,
        speed_limit_kmh_override: Optional[float] = None,
        weather: Optional[WeatherCondition] = None,
        ev_share_override: Optional[float] = None,
        av_share_override: Optional[float] = None,
        deployment_context: Optional[DeploymentContext] = None,
        custom_names: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        self.sim = TrafficSimulation(
            mode=mode,
            scenario_id=scenario_id,
            seed=seed,
            density_scale=density_scale,
            region_id=region_id,
            topology_override=topology_override,
            traffic_side_override=traffic_side_override,
            lanes_override=lanes_override,
            speed_limit_kmh_override=speed_limit_kmh_override,
            weather=weather,
            ev_share_override=ev_share_override,
            av_share_override=av_share_override,
            deployment_context=deployment_context,
            custom_names=custom_names,
        )
        self.run_id = uuid.uuid4().hex[:8]
        self._logged_dec_ids = 0
        self._logged_alert_ids = 0
        for _ in range(24):
            self.sim.step(0.25)
        self._flush_new_logs()
        return self._snapshot_with_db()

    def handle(self, req: Dict[str, Any]) -> Dict[str, Any]:
        cmd = req.get("cmd", "state")
        args = req.get("args", {}) or {}

        if cmd == "state":
            return self._snapshot_with_db()

        elif cmd == "step":
            steps = max(1, min(20, int(args.get("steps", 1))))
            for _ in range(steps):
                self.sim.step(0.25)
            self._flush_new_logs()
            return self._snapshot_with_db()

        elif cmd == "reset":
            mode_str = str(args.get("mode", self.sim.mode.value))
            mode = ControllerMode(mode_str) if mode_str in ControllerMode._value2member_map_ else ControllerMode.NIRVAHA_ADAPTIVE
            scenario_id = str(args.get("scenario_id", self.sim.scenario_id))
            density = float(args.get("density_scale", self.sim.density_scale))
            seed = int(args.get("seed", self.sim.seed))
            region_id = str(args.get("region_id", self.sim.region_id))
            weather_str = args.get("weather")
            weather = (
                WeatherCondition(str(weather_str))
                if weather_str and str(weather_str) in WeatherCondition._value2member_map_
                else None
            )
            return self._rebuild_simulation(
                mode=mode,
                scenario_id=scenario_id,
                seed=seed,
                density_scale=density,
                region_id=region_id,
                topology_override=self.sim.topology,
                traffic_side_override=self.sim.traffic_side,
                lanes_override=self.sim.lanes_per_direction,
                speed_limit_kmh_override=self.sim.speed_limit_kmh,
                weather=weather,
                ev_share_override=self.sim.ev_share_override,
                av_share_override=self.sim.av_share_override,
                deployment_context=self.sim.deployment_context,
            )

        elif cmd == "configure_twin":
            mode_str = str(args.get("mode", self.sim.mode.value))
            mode = ControllerMode(mode_str) if mode_str in ControllerMode._value2member_map_ else self.sim.mode
            scenario_id = str(args.get("scenario_id", self.sim.scenario_id))
            region_id = str(args.get("region_id", self.sim.region_id))
            density = float(args.get("density_scale", self.sim.density_scale))
            seed = int(args.get("seed", 42))

            topo_str = args.get("topology")
            topo = TopologyType(str(topo_str)) if topo_str and str(topo_str) in TopologyType._value2member_map_ else None

            side_str = args.get("traffic_side")
            side = TrafficSide(str(side_str)) if side_str and str(side_str) in TrafficSide._value2member_map_ else None

            lanes_val = args.get("lanes_per_direction", args.get("lanes"))
            lanes = int(lanes_val) if lanes_val is not None else None

            speed_val = args.get("speed_limit_kmh")
            speed = float(speed_val) if speed_val is not None else None

            weather_str = args.get("weather")
            weather = (
                WeatherCondition(str(weather_str))
                if weather_str and str(weather_str) in WeatherCondition._value2member_map_
                else None
            )

            ev_val = args.get("ev_share_override")
            ev_share = float(ev_val) if ev_val is not None else None
            av_val = args.get("av_share_override")
            av_share = float(av_val) if av_val is not None else None

            dep_str = args.get("deployment_context")
            dep_ctx = (
                DeploymentContext(str(dep_str))
                if dep_str and str(dep_str) in DeploymentContext._value2member_map_
                else None
            )

            custom_names = args.get("custom_names")
            names_list = [str(n) for n in custom_names] if isinstance(custom_names, list) else None

            return self._rebuild_simulation(
                mode=mode,
                scenario_id=scenario_id,
                seed=seed,
                density_scale=density,
                region_id=region_id,
                topology_override=topo,
                traffic_side_override=side,
                lanes_override=lanes,
                speed_limit_kmh_override=speed,
                weather=weather,
                ev_share_override=ev_share,
                av_share_override=av_share,
                deployment_context=dep_ctx,
                custom_names=names_list,
            )

        elif cmd == "import_geojson":
            raw_geojson = args.get("geojson")
            if isinstance(raw_geojson, str):
                geojson_obj = json.loads(raw_geojson)
            elif isinstance(raw_geojson, dict):
                geojson_obj = raw_geojson
            else:
                raise ValueError("Provide a GeoJSON FeatureCollection object or JSON string.")

            parsed = parse_geojson_to_topology(geojson_obj)
            topo = TopologyType(parsed["inferred_topology"])
            side_str = args.get("traffic_side")
            side = (
                TrafficSide(str(side_str))
                if side_str and str(side_str) in TrafficSide._value2member_map_
                else self.sim.traffic_side
            )
            lanes_val = args.get("lanes_per_direction")
            lanes = int(lanes_val) if lanes_val is not None else self.sim.lanes_per_direction
            snap = self._rebuild_simulation(
                mode=self.sim.mode,
                scenario_id=self.sim.scenario_id,
                seed=int(args.get("seed", 42)),
                density_scale=self.sim.density_scale,
                region_id=self.sim.region_id,
                topology_override=topo,
                traffic_side_override=side,
                lanes_override=lanes,
                speed_limit_kmh_override=self.sim.speed_limit_kmh,
                weather=self.sim.weather,
                deployment_context=DeploymentContext.MAP_BASED_ENVIRONMENT,
                custom_names=parsed.get("node_labels") or None,
            )
            return {"geojson_summary": parsed, "snapshot": snap}

        elif cmd == "set_mode":
            mode_str = str(args.get("mode", "NIRVAHA_ADAPTIVE"))
            if mode_str in ControllerMode._value2member_map_:
                self.sim.set_mode(ControllerMode(mode_str))
            return self._snapshot_with_db()

        elif cmd == "set_density":
            self.sim.set_density_scale(float(args.get("density_scale", 1.0)))
            return self._snapshot_with_db()

        elif cmd == "set_weather":
            w_str = str(args.get("weather", "CLEAR"))
            if w_str not in WeatherCondition._value2member_map_:
                raise ValueError(f"Unsupported weather condition: {w_str}")
            self.sim.set_weather(WeatherCondition(w_str))
            return self._snapshot_with_db()

        elif cmd == "set_fault":
            iid = str(args.get("intersection_id", "I1"))
            active = bool(args.get("active", True))
            ok = self.sim.set_intersection_fault(iid, active)
            return {"ok": ok, "snapshot": self._snapshot_with_db()}

        elif cmd == "dispatch_emergency":
            start_entry = args.get("start_entry_id")
            exit_node = args.get("exit_intersection_id")
            exit_side_str = str(args.get("exit_side", "E"))
            exit_side = Direction(exit_side_str) if exit_side_str in Direction._value2member_map_ else Direction.EAST
            em_cls_str = str(args.get("emergency_class", "AMBULANCE"))
            em_cls = (
                VehicleClass(em_cls_str)
                if em_cls_str in VehicleClass._value2member_map_
                else VehicleClass.AMBULANCE
            )
            vid = self.sim.dispatch_emergency(
                str(start_entry) if start_entry else None,
                str(exit_node) if exit_node else None,
                exit_side,
                em_cls,
            )
            return {"dispatched_id": vid, "snapshot": self._snapshot_with_db()}

        elif cmd == "set_incident":
            default_link = self.sim.network.internal_links[0].id if self.sim.network.internal_links else self.sim.network.entry_links[0].id
            link_id = str(args.get("link_id") or default_link)
            active = bool(args.get("active", True))
            lane = int(args.get("lane", 0))
            pos = float(args.get("pos", 135.0))
            reason = str(args.get("reason", "Simulated lane obstruction"))
            kind = str(args.get("kind", "LANE_BLOCKAGE"))
            ok = self.sim.set_incident(link_id, active, lane, pos, reason, kind)
            return {"ok": ok, "snapshot": self._snapshot_with_db()}

        elif cmd == "vision":
            iid = str(args.get("intersection_id", "I1"))
            if iid not in self.sim.network.intersections and self.sim.network.intersections:
                iid = next(iter(self.sim.network.intersections.keys()))
            return self.perception.analyze(self.sim, iid)

        elif cmd == "set_perception_provider":
            provider_id = str(args.get("provider_id", "classical_cv"))
            endpoint_url = args.get("endpoint_url")
            iid = str(args.get("intersection_id", "I1"))
            if iid not in self.sim.network.intersections and self.sim.network.intersections:
                iid = next(iter(self.sim.network.intersections.keys()))
            ok = self.perception.set_provider(
                provider_id,
                str(endpoint_url) if endpoint_url is not None else None,
            )
            analysis = self.perception.analyze(self.sim, iid)
            return {"ok": ok, "active_provider_id": self.perception.active_provider_id, "analysis": analysis}

        elif cmd == "compare":
            scenario_id = str(args.get("scenario_id", self.sim.scenario_id))
            duration_s = float(args.get("duration_s", 180.0))
            seed = int(args.get("seed", 101))
            density = float(args.get("density_scale", self.sim.density_scale))
            region_id = str(args.get("region_id", self.sim.region_id))

            topo_str = args.get("topology")
            topo = (
                TopologyType(str(topo_str))
                if topo_str and str(topo_str) in TopologyType._value2member_map_
                else self.sim.topology
            )
            side_str = args.get("traffic_side")
            side = (
                TrafficSide(str(side_str))
                if side_str and str(side_str) in TrafficSide._value2member_map_
                else self.sim.traffic_side
            )
            w_str = args.get("weather")
            weather = (
                WeatherCondition(str(w_str))
                if w_str and str(w_str) in WeatherCondition._value2member_map_
                else self.sim.weather
            )

            res = run_scientific_comparison(
                scenario_id=scenario_id,
                duration_s=duration_s,
                seed=seed,
                density_scale=density,
                region_id=region_id,
                weather=weather,
                topology_override=topo,
                traffic_side_override=side,
            )
            self._last_benchmark = res
            self.db.log_benchmark(scenario_id, duration_s, seed, res["fixed_time"], res["nirvaha_adaptive"])
            return res

        elif cmd == "export_benchmark_csv":
            res = self._last_benchmark
            if res is None or args.get("scenario_id"):
                scenario_id = str(args.get("scenario_id", self.sim.scenario_id))
                duration_s = float(args.get("duration_s", 180.0))
                seed = int(args.get("seed", 101))
                density = float(args.get("density_scale", self.sim.density_scale))
                region_id = str(args.get("region_id", self.sim.region_id))
                res = run_scientific_comparison(
                    scenario_id=scenario_id,
                    duration_s=duration_s,
                    seed=seed,
                    density_scale=density,
                    region_id=region_id,
                    weather=self.sim.weather,
                    topology_override=self.sim.topology,
                    traffic_side_override=self.sim.traffic_side,
                )
                self._last_benchmark = res
            csv_text = benchmark_to_csv(res)
            return {
                "csv": csv_text,
                "filename": f"nirvaha_benchmark_{res['scenario_id'].lower()}_{res['seed']}.csv",
            }

        elif cmd == "scenarios":
            return {
                "scenarios": [
                    {
                        "id": s.id,
                        "name": s.name,
                        "description": s.description,
                        "category": s.category,
                        "demand_multiplier": s.demand_multiplier,
                        "default_weather": s.default_weather.value,
                    }
                    for s in SCENARIOS.values()
                ]
            }

        elif cmd == "regions":
            return {
                "regions": [
                    {
                        "id": r.id,
                        "name": r.name,
                        "country": r.country,
                        "city": r.city,
                        "traffic_side": r.traffic_side.value,
                        "road_class": r.road_class.value,
                        "topology": r.topology.value,
                        "lanes_per_direction": r.lanes_per_direction,
                        "speed_limit_kmh": r.speed_limit_kmh,
                        "has_cycle_lanes": r.has_cycle_lanes,
                        "pedestrian_rate_per_min": r.pedestrian_rate_per_min,
                        "cyclist_rate_per_min": r.cyclist_rate_per_min,
                        "vehicle_mix": r.vehicle_mix,
                        "emergency_protocol": r.emergency_protocol,
                        "deployment_context": r.deployment_context.value,
                        "calibration_note": r.calibration_note,
                    }
                    for r in REGION_PROFILES.values()
                ]
            }

        else:
            return {"error": f"Unknown command: {cmd}"}


def main() -> None:
    runtime = BridgeRuntime()
    sys.stdout.write(json.dumps({"ready": True}) + "\n")
    sys.stdout.flush()

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        req_id = None
        try:
            payload = json.loads(line)
            req_id = payload.get("req_id")
            result = runtime.handle(payload)
            out = {"req_id": req_id, "ok": True, "data": result}
        except Exception as exc:
            out = {"req_id": req_id, "ok": False, "error": str(exc)}
        sys.stdout.write(json.dumps(out) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
