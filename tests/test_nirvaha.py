"""Comprehensive unit and integration verification suite for NIRVĀHA."""

from __future__ import annotations

import os
import tempfile
import unittest

from nirvaha.benchmark import benchmark_to_csv, run_scientific_comparison
from nirvaha.database import TelemetryDatabase
from nirvaha.geo import (
    DeploymentContext,
    TopologyType,
    TrafficSide,
    parse_geojson_to_topology,
)
from nirvaha.models import (
    ControllerMode,
    Direction,
    PhaseId,
    SignalColor,
    TurnIntent,
    VehicleClass,
    WeatherCondition,
)
from nirvaha.network import RoadNetwork
from nirvaha.perception import PerceptionPipelineManager
from nirvaha.safety import (
    MOVEMENT_CONFLICT_MATRIX,
    MOVEMENT_CONFLICT_MATRIX_LHT,
    PHASE_PERMITTED_PEDESTRIANS,
    PHASE_PERMITTED_VEHICLES,
    PHASE_PERMITTED_VEHICLES_LHT,
    movement_signal_color,
    verify_phase_conflict_free,
)
from nirvaha.simulation import TrafficSimulation
from nirvaha.vision import ClassicalVisionAnalyzer


class TestNirvahaSystem(unittest.TestCase):
    def test_conflict_matrix_safety_invariants(self) -> None:
        """No signal phase may permit conflicting vehicle movements or mix vehicles with pedestrian walk."""
        for phase in PhaseId:
            self.assertTrue(verify_phase_conflict_free(phase, TrafficSide.RHT), f"Unsafe RHT phase: {phase}")
            self.assertTrue(verify_phase_conflict_free(phase, TrafficSide.LHT), f"Unsafe LHT phase: {phase}")
        self.assertIn(
            (Direction.EAST, TurnIntent.STRAIGHT),
            MOVEMENT_CONFLICT_MATRIX[(Direction.NORTH, TurnIntent.STRAIGHT)],
        )
        self.assertIn(
            (Direction.SOUTH, TurnIntent.STRAIGHT),
            MOVEMENT_CONFLICT_MATRIX[(Direction.NORTH, TurnIntent.LEFT)],
        )
        self.assertIn(
            (Direction.SOUTH, TurnIntent.STRAIGHT),
            MOVEMENT_CONFLICT_MATRIX_LHT[(Direction.NORTH, TurnIntent.RIGHT)],
        )
        self.assertEqual(len(PHASE_PERMITTED_VEHICLES[PhaseId.PEDESTRIAN_ALL]), 0)
        self.assertEqual(len(PHASE_PERMITTED_VEHICLES_LHT[PhaseId.PEDESTRIAN_ALL]), 0)
        self.assertEqual(len(PHASE_PERMITTED_PEDESTRIANS[PhaseId.PEDESTRIAN_ALL]), 4)

    def test_network_topology_and_dijkstra_routing(self) -> None:
        net = RoadNetwork()
        self.assertEqual(len(net.intersections), 4)
        self.assertEqual(len(net.internal_links), 8)
        self.assertEqual(len(net.entry_links), 8)
        self.assertEqual(len(net.exit_links), 8)
        path = net.shortest_intersection_path("I1", "I4")
        self.assertEqual(path[0], "I1")
        self.assertEqual(path[-1], "I4")
        self.assertEqual(len(path), 3)

    def test_no_vehicle_overlap_and_safe_clearance(self) -> None:
        """Vehicles on the same lane must maintain physical separation without impossible overlap."""
        sim = TrafficSimulation(mode=ControllerMode.NIRVAHA_ADAPTIVE, scenario_id="TIDAL_MORNING_RUSH", seed=77)
        for _ in range(360):
            sim.step(0.25)
            by_ll, in_box = sim._group_vehicles_by_link_lane()
            for (_lid, _lane), vehs in by_ll.items():
                for i in range(len(vehs) - 1):
                    follower = vehs[i]
                    leader = vehs[i + 1]
                    rear_of_leader = leader.distance_on_link - leader.spec.length
                    self.assertGreaterEqual(
                        rear_of_leader - follower.distance_on_link,
                        0.4,
                        f"Overlap detected between {follower.id} and {leader.id}",
                    )
            for iid, inst in sim.network.intersections.items():
                if in_box.get(iid, 0) > 0 and not inst.in_all_red:
                    for d in Direction:
                        for t in TurnIntent:
                            if movement_signal_color(inst, d, t) == SignalColor.GREEN:
                                self.assertIn((d, t), PHASE_PERMITTED_VEHICLES[inst.active_phase])

    def test_deterministic_reproducibility(self) -> None:
        """Two simulations with identical seed and mode must produce bit-identical metrics."""
        s1 = TrafficSimulation(mode=ControllerMode.NIRVAHA_ADAPTIVE, scenario_id="BALANCED_URBAN", seed=55)
        s2 = TrafficSimulation(mode=ControllerMode.NIRVAHA_ADAPTIVE, scenario_id="BALANCED_URBAN", seed=55)
        for _ in range(200):
            s1.step(0.25)
            s2.step(0.25)
        self.assertEqual(s1.compute_metrics(), s2.compute_metrics())
        self.assertEqual(len(s1.controller.decisions), len(s2.controller.decisions))

    def test_emergency_corridor_preemption_and_clearance(self) -> None:
        sim = TrafficSimulation(mode=ControllerMode.NIRVAHA_ADAPTIVE, scenario_id="BALANCED_URBAN", seed=12)
        for _ in range(40):
            sim.step(0.25)
        em_id = sim.dispatch_emergency("EXT_W_to_I1", "I4", Direction.EAST, VehicleClass.FIRE_ENGINE)
        self.assertIsNotNone(em_id)
        preempt_seen = False
        for _ in range(360):
            sim.step(0.25)
            if any(d.trigger_type == "EMERGENCY_PREEMPTION" for d in sim.controller.decisions):
                preempt_seen = True
        self.assertTrue(preempt_seen, "Expected EMERGENCY_PREEMPTION decision record")
        self.assertGreaterEqual(len(sim.emergency_delays), 1, "Emergency vehicle should complete corridor traversal")

    def test_classical_vision_pipeline(self) -> None:
        sim = TrafficSimulation(mode=ControllerMode.NIRVAHA_ADAPTIVE, scenario_id="BALANCED_URBAN", seed=9)
        for _ in range(60):
            sim.step(0.25)
        vis = ClassicalVisionAnalyzer()
        res = vis.analyze_intersection(sim, "I1")
        self.assertTrue(res["frame_data_url"].startswith("data:image/png;base64,"))
        self.assertGreaterEqual(res["cv_detected_total"], 0)
        self.assertEqual(set(res["cv_roi_counts"].keys()), {"N", "E", "S", "W"})

    def test_sqlite_persistence_and_3way_benchmark_csv(self) -> None:
        cmp = run_scientific_comparison("BALANCED_URBAN", duration_s=90.0, seed=101)
        self.assertIn("fixed_time", cmp)
        self.assertIn("nirvaha_adaptive", cmp)
        self.assertIn("nirvaha_v2i_predictive", cmp)
        self.assertGreater(cmp["nirvaha_adaptive"]["total_exited"], 0)
        self.assertGreater(cmp["nirvaha_v2i_predictive"]["total_exited"], 0)

        csv_out = benchmark_to_csv(cmp)
        self.assertIn("NIRVAHA_V2I_Predictive", csv_out)
        self.assertIn("avg_wait_time_s", csv_out)

        with tempfile.TemporaryDirectory() as tmp:
            db = TelemetryDatabase(os.path.join(tmp, "test.db"))
            db.log_benchmark("BALANCED_URBAN", 90.0, 101, cmp["fixed_time"], cmp["nirvaha_adaptive"])
            counts = db.get_summary_counts()
            self.assertEqual(counts["benchmarks_logged"], 1)

    def test_lht_topologies_and_multi_lane_separation(self) -> None:
        """LHT 1x3 3-lane corridor and 1x1 junction run cleanly without impossible overlap."""
        s_1x3 = TrafficSimulation(
            mode=ControllerMode.NIRVAHA_V2I_PREDICTIVE,
            region_id="IN_BLR_CORRIDOR",
            topology_override=TopologyType.CORRIDOR_1X3,
            traffic_side_override=TrafficSide.LHT,
            lanes_override=3,
            seed=88,
        )
        self.assertEqual(len(s_1x3.network.intersections), 3)
        self.assertEqual(len(s_1x3.network.internal_links), 4)
        for _ in range(180):
            s_1x3.step(0.25)
            by_ll, _ = s_1x3._group_vehicles_by_link_lane()
            for (_lid, _lane), vehs in by_ll.items():
                for i in range(len(vehs) - 1):
                    rear = vehs[i + 1].distance_on_link - vehs[i + 1].spec.length
                    self.assertGreaterEqual(rear - vehs[i].distance_on_link, 0.4)

        s_1x1 = TrafficSimulation(
            region_id="JP_TOKYO_SHIBUYA",
            topology_override=TopologyType.SINGLE_1X1,
            traffic_side_override=TrafficSide.LHT,
            seed=19,
        )
        self.assertEqual(len(s_1x1.network.intersections), 1)
        for _ in range(80):
            s_1x1.step(0.25)
        self.assertGreater(s_1x1.compute_metrics()["active_vehicles"], 0)

    def test_geojson_import_and_map_context(self) -> None:
        sample = {
            "type": "FeatureCollection",
            "features": [
                {"type": "Feature", "properties": {"name": "Alpha Junction"}, "geometry": {"type": "Point", "coordinates": [77.6, 12.9]}},
                {"type": "Feature", "properties": {"name": "Beta Junction"}, "geometry": {"type": "Point", "coordinates": [77.61, 12.9]}},
                {"type": "Feature", "properties": {}, "geometry": {"type": "LineString", "coordinates": [[77.6, 12.9], [77.61, 12.9]]}},
            ],
        }
        parsed = parse_geojson_to_topology(sample)
        self.assertEqual(parsed["deployment_context"], DeploymentContext.MAP_BASED_ENVIRONMENT.value)
        self.assertEqual(parsed["inferred_topology"], TopologyType.CORRIDOR_1X3.value)
        self.assertGreater(parsed["estimated_span_m"], 200.0)
        with self.assertRaises(ValueError):
            parse_geojson_to_topology({"type": "FeatureCollection", "features": []})

    def test_weather_hazard_and_signal_fault_interlock(self) -> None:
        sim = TrafficSimulation(
            scenario_id="FLOODED_SIGNAL_FAULT",
            weather=WeatherCondition.FLOODED_ROAD,
            seed=31,
        )
        for _ in range(120):
            sim.step(0.25)
        self.assertTrue(sim.network.intersections["I2"].signal_fault_flash)
        self.assertTrue(
            any(a.category.value == "INTERSECTION_FAULT" for a in sim.safety.recent_alerts),
            "Faulted intersection should emit INTERSECTION_FAULT safety alert",
        )

    def test_perception_adapter_fallback_and_privacy_policy(self) -> None:
        sim = TrafficSimulation(scenario_id="FUTURE_EV_AV_V2I_2035", seed=23)
        for _ in range(60):
            sim.step(0.25)
        mgr = PerceptionPipelineManager()
        mgr.set_provider("local_yolo_rest", None)
        res = mgr.analyze(sim, "I1")
        self.assertTrue(res["fallback_used"])
        self.assertEqual(res["source_classification"], "CLASSICAL_CV_LOCAL")
        self.assertTrue(res["privacy_policy"]["plate_redaction_enforced"])
        for trk in res["anonymized_tracks_sample"]:
            self.assertTrue(trk["track_id"].startswith("TRK_"))

    def test_emergency_all_classes_and_i3_to_i4_corridor(self) -> None:
        """Ambulance, Fire Engine, and Police complete multi-intersection corridors via both I2 and I3_to_I4."""
        for vcls in (VehicleClass.AMBULANCE, VehicleClass.FIRE_ENGINE, VehicleClass.POLICE):
            for force_i3 in (False, True):
                sim = TrafficSimulation(mode=ControllerMode.NIRVAHA_ADAPTIVE, scenario_id="BALANCED_URBAN", seed=12)
                for _ in range(40):
                    sim.step(0.25)
                em_id = sim.dispatch_emergency("EXT_W_to_I1", "I4", Direction.EAST, vcls)
                self.assertIsNotNone(em_id)
                if force_i3 and em_id in sim.vehicles:
                    em = sim.vehicles[em_id]
                    em.route_links = ["EXT_W_to_I1", "I1_to_I3", "I3_to_I4", "I4_to_EXT_E"]
                    em.route_turns = [TurnIntent.RIGHT, TurnIntent.LEFT, TurnIntent.STRAIGHT]
                    em.emergency_target_intersections = ["I1", "I3", "I4"]

                for _ in range(360):
                    sim.step(0.25)
                    by_ll, in_box = sim._group_vehicles_by_link_lane()
                    for (_lid, _lane), vehs in by_ll.items():
                        for i in range(len(vehs) - 1):
                            rear = vehs[i + 1].distance_on_link - vehs[i + 1].spec.length
                            self.assertGreaterEqual(rear - vehs[i].distance_on_link, 0.4)
                    for iid, inst in sim.network.intersections.items():
                        self.assertTrue(verify_phase_conflict_free(inst.active_phase, sim.traffic_side))
                        if inst.active_phase == PhaseId.PEDESTRIAN_ALL and not inst.in_all_red:
                            self.assertEqual(in_box.get(iid, 0), 0)

                self.assertTrue(
                    any(d.trigger_type == "EMERGENCY_PREEMPTION" for d in sim.controller.decisions),
                    f"Preemption not logged for {vcls.value} (force_i3={force_i3})",
                )
                self.assertGreaterEqual(
                    len(sim.emergency_delays),
                    1,
                    f"{vcls.value} failed to clear corridor (force_i3={force_i3})",
                )

    def test_emergency_clearance_under_congestion_and_blocking_leader(self) -> None:
        """Previously deadlocking seeds and congested blocking-leader cases must clear safely without breaking invariants."""
        for seed in (5, 10, 30):
            sim = TrafficSimulation(
                mode=ControllerMode.NIRVAHA_V2I_PREDICTIVE,
                scenario_id="TIDAL_MORNING_RUSH",
                seed=seed,
            )
            for _ in range(40):
                sim.step(0.25)
            em_id = sim.dispatch_emergency("EXT_W_to_I1", "I4", Direction.EAST, VehicleClass.FIRE_ENGINE)
            self.assertIsNotNone(em_id)
            for _ in range(400):
                sim.step(0.25)
                by_ll, in_box = sim._group_vehicles_by_link_lane()
                for (_lid, _lane), vehs in by_ll.items():
                    for i in range(len(vehs) - 1):
                        rear = vehs[i + 1].distance_on_link - vehs[i + 1].spec.length
                        self.assertGreaterEqual(rear - vehs[i].distance_on_link, 0.4)
                for iid, inst in sim.network.intersections.items():
                    if in_box.get(iid, 0) > 0 and not inst.in_all_red:
                        self.assertNotEqual(inst.active_phase, PhaseId.PEDESTRIAN_ALL)
            self.assertGreaterEqual(
                len(sim.emergency_delays),
                1,
                f"FIRE_ENGINE failed under congestion at seed={seed}",
            )


if __name__ == "__main__":
    unittest.main()
