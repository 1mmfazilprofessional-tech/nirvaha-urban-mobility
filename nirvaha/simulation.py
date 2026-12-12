"""Deterministic Multi-Intersection Urban Traffic Simulation Engine with Global Geo, Weather, & Future Mobility."""

from __future__ import annotations

import math
import random
from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple

from .emergency import EmergencyCoordinator
from .geo import (
    DeploymentContext,
    REGION_PROFILES,
    RegionProfile,
    TopologyType,
    TrafficSide,
)
from .models import (
    CONNECTED_CLASSES,
    ControllerMode,
    Direction,
    EMERGENCY_CLASSES,
    PhaseId,
    RoadLink,
    SignalColor,
    TurnIntent,
    Vehicle,
    VehicleClass,
    WEATHER_PROFILES,
    WeatherCondition,
)
from .network import RoadNetwork
from .optimizer import SignalControllerEngine
from .safety import (
    SafetyMonitor,
    YELLOW_CLEARANCE_S,
    approach_display_color,
    approach_left_color,
    movement_signal_color,
)


@dataclass(frozen=True)
class ScenarioConfig:
    id: str
    name: str
    description: str
    category: str  # "BASELINE" | "PRESENT_CHALLENGE" | "FUTURE_MOBILITY"
    demand_multiplier: float
    directional_bias: Dict[Direction, float]
    pedestrian_rate_per_min: float
    truck_bus_ratio: float
    default_weather: WeatherCondition = WeatherCondition.CLEAR
    auto_incident: Optional[Tuple[str, int, float, str, str]] = None
    auto_emergency_at_s: Optional[float] = None
    auto_emergency_class: VehicleClass = VehicleClass.AMBULANCE
    auto_fault_node: Optional[str] = None
    ev_boost: float = 0.0
    av_boost: float = 0.0


SCENARIOS: Dict[str, ScenarioConfig] = {
    "BALANCED_URBAN": ScenarioConfig(
        id="BALANCED_URBAN",
        name="Balanced Urban Arterial",
        description="Steady four-directional urban demand with mixed cars, SUVs, buses, motorcycles, trucks, and pedestrians.",
        category="BASELINE",
        demand_multiplier=1.0,
        directional_bias={Direction.NORTH: 1.0, Direction.SOUTH: 1.0, Direction.EAST: 1.0, Direction.WEST: 1.0},
        pedestrian_rate_per_min=8.0,
        truck_bus_ratio=0.16,
    ),
    "TIDAL_MORNING_RUSH": ScenarioConfig(
        id="TIDAL_MORNING_RUSH",
        name="Tidal Morning Peak Surge",
        description="Heavy inbound West-to-East and North-to-South commuter tidal wave creating asymmetric arterial pressure.",
        category="PRESENT_CHALLENGE",
        demand_multiplier=1.38,
        directional_bias={Direction.WEST: 1.85, Direction.NORTH: 1.45, Direction.EAST: 0.65, Direction.SOUTH: 0.75},
        pedestrian_rate_per_min=11.0,
        truck_bus_ratio=0.18,
    ),
    "INCIDENT_SPILLBACK": ScenarioConfig(
        id="INCIDENT_SPILLBACK",
        name="Arterial Lane Incident & Spillback",
        description="High corridor demand with an active lane obstruction on I1->I2 triggering spillback protection and rerouted green splits.",
        category="PRESENT_CHALLENGE",
        demand_multiplier=1.25,
        directional_bias={Direction.WEST: 1.6, Direction.NORTH: 1.2, Direction.EAST: 0.8, Direction.SOUTH: 1.0},
        pedestrian_rate_per_min=9.0,
        truck_bus_ratio=0.20,
        auto_incident=("I1_to_I2", 0, 140.0, "Stalled heavy vehicle blocking outer lane", "BREAKDOWN"),
    ),
    "EMERGENCY_CORRIDOR": ScenarioConfig(
        id="EMERGENCY_CORRIDOR",
        name="Priority Emergency Corridor",
        description="Dense arterial flow with an ambulance traversing the arterial grid under multi-intersection lookahead preemption.",
        category="PRESENT_CHALLENGE",
        demand_multiplier=1.22,
        directional_bias={Direction.WEST: 1.3, Direction.NORTH: 1.2, Direction.EAST: 1.1, Direction.SOUTH: 1.1},
        pedestrian_rate_per_min=10.0,
        truck_bus_ratio=0.15,
        auto_emergency_at_s=8.0,
        auto_emergency_class=VehicleClass.AMBULANCE,
    ),
    "PRESENT_RUSH_RAIN": ScenarioConfig(
        id="PRESENT_RUSH_RAIN",
        name="Monsoon Rush & Road Construction",
        description="Heavy rain reducing traction and sight distance combined with an arterial construction lane closure.",
        category="PRESENT_CHALLENGE",
        demand_multiplier=1.28,
        directional_bias={Direction.WEST: 1.5, Direction.NORTH: 1.3, Direction.EAST: 0.9, Direction.SOUTH: 0.9},
        pedestrian_rate_per_min=10.0,
        truck_bus_ratio=0.18,
        default_weather=WeatherCondition.HEAVY_RAIN,
        auto_incident=("I1_to_I2", 0, 120.0, "Active roadwork barrier cone zone", "CONSTRUCTION"),
    ),
    "FLOODED_SIGNAL_FAULT": ScenarioConfig(
        id="FLOODED_SIGNAL_FAULT",
        name="Flooded Arterial & Signal Outage",
        description="Localized flooding and a degraded intersection controller cabinet operating in caution flash mode.",
        category="PRESENT_CHALLENGE",
        demand_multiplier=1.15,
        directional_bias={Direction.WEST: 1.4, Direction.NORTH: 1.1, Direction.EAST: 1.0, Direction.SOUTH: 1.0},
        pedestrian_rate_per_min=7.0,
        truck_bus_ratio=0.15,
        default_weather=WeatherCondition.FLOODED_ROAD,
        auto_fault_node="I2",
    ),
    "SCHOOL_ZONE_PEAK": ScenarioConfig(
        id="SCHOOL_ZONE_PEAK",
        name="School Zone Drop-Off & Crosswalk Surge",
        description="High school-bus and pedestrian crossing volume with speed-capped safety protection.",
        category="PRESENT_CHALLENGE",
        demand_multiplier=1.08,
        directional_bias={Direction.NORTH: 1.2, Direction.SOUTH: 1.2, Direction.EAST: 1.0, Direction.WEST: 1.0},
        pedestrian_rate_per_min=18.0,
        truck_bus_ratio=0.22,
    ),
    "FUTURE_EV_AV_V2I_2035": ScenarioConfig(
        id="FUTURE_EV_AV_V2I_2035",
        name="2035 Connected EV/AV Smart Corridor",
        description="Future mobility mix with 45% EVs, 35% V2I Autonomous Vehicles, electric transit buses, and predictive platoon coordination.",
        category="FUTURE_MOBILITY",
        demand_multiplier=1.35,
        directional_bias={Direction.WEST: 1.4, Direction.NORTH: 1.3, Direction.EAST: 1.1, Direction.SOUTH: 1.0},
        pedestrian_rate_per_min=12.0,
        truck_bus_ratio=0.14,
        ev_boost=0.32,
        av_boost=0.30,
    ),
}


class TrafficSimulation:
    """Core deterministic traffic simulation stepping kinematics, signals, weather, and safety."""

    def __init__(
        self,
        mode: ControllerMode = ControllerMode.NIRVAHA_ADAPTIVE,
        scenario_id: str = "BALANCED_URBAN",
        seed: int = 42,
        density_scale: float = 1.0,
        region_id: str = "GLOBAL_URBAN_2X2",
        topology_override: Optional[TopologyType] = None,
        traffic_side_override: Optional[TrafficSide] = None,
        lanes_override: Optional[int] = None,
        speed_limit_kmh_override: Optional[float] = None,
        weather: Optional[WeatherCondition] = None,
        ev_share_override: Optional[float] = None,
        av_share_override: Optional[float] = None,
        deployment_context: Optional[DeploymentContext] = None,
        custom_names: Optional[List[str]] = None,
    ) -> None:
        self.mode = mode
        self.scenario_id = scenario_id if scenario_id in SCENARIOS else "BALANCED_URBAN"
        self.scenario = SCENARIOS[self.scenario_id]
        self.seed = seed
        self.density_scale = max(0.3, min(2.2, density_scale))

        self.region_id = region_id if region_id in REGION_PROFILES else "GLOBAL_URBAN_2X2"
        self.region: RegionProfile = REGION_PROFILES[self.region_id]

        self.topology = topology_override or self.region.topology
        self.traffic_side = traffic_side_override or self.region.traffic_side
        self.lanes_per_direction = max(1, min(3, lanes_override or self.region.lanes_per_direction))
        self.speed_limit_kmh = max(20.0, min(110.0, speed_limit_kmh_override or self.region.speed_limit_kmh))
        self.weather = weather or self.scenario.default_weather
        self.deployment_context = deployment_context or self.region.deployment_context
        self.ev_share_override = ev_share_override
        self.av_share_override = av_share_override

        self._demand_rng = random.Random(seed)

        self.network = RoadNetwork(
            topology=self.topology,
            traffic_side=self.traffic_side,
            lanes_per_direction=self.lanes_per_direction,
            custom_names=custom_names,
        )
        self.safety = SafetyMonitor(self.network)
        self.controller = SignalControllerEngine(self.network, mode)
        self.emergency = EmergencyCoordinator(self.network, self.safety)

        self.sim_time: float = 0.0
        self.dt: float = 0.25
        self.vehicles: Dict[str, Vehicle] = {}
        self.exited_vehicles: List[Vehicle] = []
        self._veh_seq = 0

        self._spawn_timers: Dict[str, float] = {}
        self._ped_timers: Dict[Tuple[str, Direction], float] = {}
        self._auto_em_dispatched = False

        self.total_spawned = 0
        self.total_exited = 0
        self.total_waiting_time_exited = 0.0
        self.total_travel_time_exited = 0.0
        self.max_queue_observed = 0
        self.emergency_delays: List[float] = []
        self.box_active_ticks = 0
        self.total_ticks = 0
        self.history: List[Dict[str, float]] = []
        self._last_history_t = -10.0

        self._init_spawners()

        # Apply scenario incidents/faults only if matching link/node exists in current topology
        if self.scenario.auto_incident:
            lid, lane, pos, reason, kind = self.scenario.auto_incident
            if lid in self.network.links:
                self.set_incident(lid, True, min(lane, self.lanes_per_direction - 1), pos, reason, kind)
        if self.scenario.auto_fault_node and self.scenario.auto_fault_node in self.network.intersections:
            self.network.intersections[self.scenario.auto_fault_node].signal_fault_flash = True

    def _init_spawners(self) -> None:
        for link in self.network.entry_links:
            self._spawn_timers[link.id] = self._demand_rng.uniform(0.3, 2.5)
        for iid in self.network.intersections:
            for d in Direction:
                self._ped_timers[(iid, d)] = self._demand_rng.uniform(1.0, 6.0)

    def set_mode(self, mode: ControllerMode) -> None:
        self.mode = mode
        self.controller.mode = mode

    def set_density_scale(self, scale: float) -> None:
        self.density_scale = max(0.3, min(2.2, scale))

    def set_weather(self, weather: WeatherCondition) -> None:
        self.weather = weather

    def set_intersection_fault(self, intersection_id: str, fault_active: bool) -> bool:
        inst = self.network.intersections.get(intersection_id)
        if not inst:
            return False
        inst.signal_fault_flash = fault_active
        return True

    def set_incident(
        self,
        link_id: str,
        active: bool,
        lane: int = 0,
        pos: float = 120.0,
        reason: str = "Lane obstruction incident",
        kind: str = "LANE_BLOCKAGE",
    ) -> bool:
        link = self.network.links.get(link_id)
        if not link:
            return False
        link.incident_active = active
        link.incident_lane = max(0, min(link.lanes - 1, lane)) if active else None
        link.incident_pos = max(30.0, min(link.length - 30.0, pos))
        link.incident_reason = reason if active else ""
        link.incident_kind = kind if active else "LANE_BLOCKAGE"
        return True

    def clear_all_incidents(self) -> None:
        for link in self.network.links.values():
            link.incident_active = False
            link.incident_lane = None
            link.incident_reason = ""

    def _sample_vehicle_class(self) -> VehicleClass:
        mix = dict(self.region.vehicle_mix)
        if self.scenario.ev_boost > 0:
            mix["ELECTRIC_VEHICLE"] = mix.get("ELECTRIC_VEHICLE", 0.1) + self.scenario.ev_boost
        if self.scenario.av_boost > 0:
            mix["AUTONOMOUS_VEHICLE"] = mix.get("AUTONOMOUS_VEHICLE", 0.05) + self.scenario.av_boost
        if self.ev_share_override is not None:
            mix["ELECTRIC_VEHICLE"] = max(0.0, self.ev_share_override)
        if self.av_share_override is not None:
            mix["AUTONOMOUS_VEHICLE"] = max(0.0, self.av_share_override)
        if self.scenario_id == "SCHOOL_ZONE_PEAK":
            mix["SCHOOL_BUS"] = mix.get("SCHOOL_BUS", 0.03) + 0.16

        if self.region.has_cycle_lanes and "CYCLIST" not in mix:
            mix["CYCLIST"] = 0.04

        items = list(mix.items())
        total_w = sum(max(0.0, w) for _, w in items) or 1.0
        r = self._demand_rng.random() * total_w
        acc = 0.0
        for cls_name, w in items:
            acc += max(0.0, w)
            if r <= acc:
                try:
                    return VehicleClass(cls_name)
                except ValueError:
                    return VehicleClass.CAR
        return VehicleClass.CAR

    def _sample_route_from_entry(self, entry_link: RoadLink) -> Tuple[List[str], List[TurnIntent]]:
        route_links = [entry_link.id]
        cur_link = entry_link
        turns: List[TurnIntent] = []

        for _ in range(4):
            node_id = cur_link.to_node
            if node_id not in self.network.intersections or cur_link.direction_at_to is None:
                break
            entry_dir = cur_link.direction_at_to
            r = self._demand_rng.random()
            if r < 0.58:
                preferred = [TurnIntent.STRAIGHT, TurnIntent.RIGHT, TurnIntent.LEFT]
            elif r < 0.80:
                preferred = [TurnIntent.RIGHT, TurnIntent.STRAIGHT, TurnIntent.LEFT]
            else:
                preferred = [TurnIntent.LEFT, TurnIntent.STRAIGHT, TurnIntent.RIGHT]

            chosen_turn = TurnIntent.STRAIGHT
            next_link: Optional[RoadLink] = None
            for t in preferred:
                cand = self.network.next_link_for_turn(node_id, entry_dir, t)
                if cand is not None:
                    if len(route_links) >= 2 and cand.to_node == self.network.links[route_links[-1]].from_node:
                        continue
                    chosen_turn = t
                    next_link = cand
                    break

            if next_link is None:
                next_link = self.network.next_link_for_turn(node_id, entry_dir, TurnIntent.STRAIGHT)
                chosen_turn = TurnIntent.STRAIGHT
            if next_link is None:
                break

            turns.append(chosen_turn)
            route_links.append(next_link.id)
            cur_link = next_link
            if next_link.is_exit:
                break

        return route_links, turns

    def _can_spawn_on_link(self, link_id: str, lane_idx: int, min_clearance: float) -> bool:
        for v in self.vehicles.values():
            if not v.in_intersection and not v.exited and v.current_link_id == link_id and v.lane_index == lane_idx:
                if v.distance_on_link - v.spec.length < min_clearance:
                    return False
        return True

    def _lane_for_turn(self, turn: TurnIntent, link: RoadLink) -> int:
        if link.lanes == 1:
            return 0
        curb_turn = TurnIntent.LEFT if self.traffic_side == TrafficSide.LHT else TurnIntent.RIGHT
        cross_turn = TurnIntent.RIGHT if self.traffic_side == TrafficSide.LHT else TurnIntent.LEFT
        median_lane = link.lanes - 1
        if turn == cross_turn:
            return median_lane
        elif turn == curb_turn:
            return 0
        # Straight prefers outer/middle lanes not blocked by cross-turners
        l0_count = sum(
            1 for v in self.vehicles.values()
            if not v.in_intersection and not v.exited and v.current_link_id == link.id and v.lane_index == 0
        )
        median_has_cross = any(
            (v.route_turns and v.route_turns[0] == cross_turn)
            for v in self.vehicles.values()
            if not v.in_intersection and not v.exited and v.current_link_id == link.id and v.lane_index == median_lane
        )
        if link.lanes == 3:
            return 1 if l0_count > 1 else 0
        l1_count = sum(
            1 for v in self.vehicles.values()
            if not v.in_intersection and not v.exited and v.current_link_id == link.id and v.lane_index == 1
        )
        return 1 if (not median_has_cross and l1_count + 1 < l0_count) else 0

    def _spawn_vehicle_on_entry(self, entry_link: RoadLink) -> None:
        v_class = self._sample_vehicle_class()
        route_links, turns = self._sample_route_from_entry(entry_link)
        first_turn = turns[0] if turns else TurnIntent.STRAIGHT
        cross_turn = TurnIntent.RIGHT if self.traffic_side == TrafficSide.LHT else TurnIntent.LEFT
        if v_class == VehicleClass.CYCLIST and first_turn != cross_turn:
            lane_idx = 0
        else:
            lane_idx = self._lane_for_turn(first_turn, entry_link)

        if not self._can_spawn_on_link(entry_link.id, lane_idx, 16.0):
            if first_turn == TurnIntent.STRAIGHT and entry_link.lanes > 1:
                alt_lane = (lane_idx + 1) % entry_link.lanes
                median_lane = entry_link.lanes - 1
                alt_has_cross = alt_lane == median_lane and any(
                    (ov.route_turns and ov.route_turns[0] == cross_turn)
                    for ov in self.vehicles.values()
                    if not ov.in_intersection and not ov.exited and ov.current_link_id == entry_link.id and ov.lane_index == alt_lane
                )
                if not alt_has_cross and self._can_spawn_on_link(entry_link.id, alt_lane, 16.0):
                    lane_idx = alt_lane
                else:
                    return
            else:
                return

        self._veh_seq += 1
        vid = f"V{self._veh_seq:04d}"
        wx, wy = self.network.lane_world_point(entry_link, lane_idx, 4.0)
        hx, hy = entry_link.heading_vec
        speed_cap_mps = (self.speed_limit_kmh / 3.6) * WEATHER_PROFILES[self.weather].speed_factor
        v = Vehicle(
            id=vid,
            v_class=v_class,
            current_link_id=entry_link.id,
            lane_index=lane_idx,
            distance_on_link=4.0,
            speed=0.0,
            accel=0.0,
            route_links=route_links,
            route_turns=turns,
            spawn_time=self.sim_time,
            world_x=wx,
            world_y=wy,
            heading_rad=math.atan2(hy, hx),
        )
        v.speed = min(v.spec.max_speed * 0.85, speed_cap_mps * 0.85)
        self.vehicles[vid] = v
        self.total_spawned += 1

    def dispatch_emergency(
        self,
        start_entry_id: Optional[str] = None,
        exit_intersection_id: Optional[str] = None,
        exit_side: Direction = Direction.EAST,
        emergency_class: VehicleClass = VehicleClass.AMBULANCE,
    ) -> Optional[str]:
        if start_entry_id is None or start_entry_id not in self.network.links:
            # Pick west-most entry link in current topology
            west_entries = [l for l in self.network.entry_links if l.direction_at_to == Direction.WEST]
            start_entry_id = west_entries[0].id if west_entries else self.network.entry_links[0].id

        if exit_intersection_id is None or exit_intersection_id not in self.network.intersections:
            exit_intersection_id = list(self.network.intersections.keys())[-1]

        if emergency_class not in EMERGENCY_CLASSES:
            emergency_class = VehicleClass.AMBULANCE

        entry_link = self.network.links[start_entry_id]
        route_links, turns, intersections = self.emergency.plan_route(
            start_entry_id, exit_intersection_id, exit_side
        )
        first_turn = turns[0] if turns else TurnIntent.STRAIGHT
        cross_turn = TurnIntent.RIGHT if self.traffic_side == TrafficSide.LHT else TurnIntent.LEFT
        lane_idx = self._lane_for_turn(first_turn, entry_link)
        spawn_dist = 4.0

        def _min_rear_on_lane(l_idx: int) -> float:
            return min(
                (
                    ov.distance_on_link - ov.spec.length
                    for ov in self.vehicles.values()
                    if not ov.in_intersection and not ov.exited and ov.current_link_id == entry_link.id and ov.lane_index == l_idx
                ),
                default=999.0,
            )

        min_rear = _min_rear_on_lane(lane_idx)
        if min_rear < 10.0 and entry_link.lanes > 1 and first_turn == TurnIntent.STRAIGHT:
            for cand in range(entry_link.lanes):
                if cand == lane_idx:
                    continue
                cand_has_cross = cand == entry_link.lanes - 1 and any(
                    (ov.route_turns and ov.route_turns[0] == cross_turn)
                    for ov in self.vehicles.values()
                    if not ov.in_intersection and not ov.exited and ov.current_link_id == entry_link.id and ov.lane_index == cand
                )
                if not cand_has_cross and _min_rear_on_lane(cand) > min_rear:
                    lane_idx = cand
                    min_rear = _min_rear_on_lane(cand)
                    break
        if min_rear < spawn_dist + 2.0:
            spawn_dist = max(0.5, min_rear - 2.2)

        self._veh_seq += 1
        vid = f"EM{self._veh_seq:03d}"
        wx, wy = self.network.lane_world_point(entry_link, lane_idx, spawn_dist)
        hx, hy = entry_link.heading_vec
        em = Vehicle(
            id=vid,
            v_class=emergency_class,
            current_link_id=entry_link.id,
            lane_index=lane_idx,
            distance_on_link=spawn_dist,
            speed=14.0,
            accel=0.0,
            route_links=route_links,
            route_turns=turns,
            spawn_time=self.sim_time,
            world_x=wx,
            world_y=wy,
            heading_rad=math.atan2(hy, hx),
            emergency_target_intersections=intersections,
        )
        self.vehicles[vid] = em
        self.total_spawned += 1
        return vid

    def _group_vehicles_by_link_lane(self) -> Tuple[Dict[Tuple[str, int], List[Vehicle]], Dict[str, int]]:
        by_ll: Dict[Tuple[str, int], List[Vehicle]] = {}
        in_box: Dict[str, int] = {iid: 0 for iid in self.network.intersections}
        for v in self.vehicles.values():
            if v.exited:
                continue
            if v.in_intersection:
                in_box[v.in_intersection] = in_box.get(v.in_intersection, 0) + 1
            else:
                by_ll.setdefault((v.current_link_id, v.lane_index), []).append(v)
        for key in by_ll:
            by_ll[key].sort(key=lambda veh: veh.distance_on_link)
        return by_ll, in_box

    def _update_spawners(self, dt: float) -> None:
        base_rate_per_sec = 0.085 * self.scenario.demand_multiplier * self.density_scale
        for link in self.network.entry_links:
            bias = 1.0
            if link.direction_at_to is not None:
                bias = self.scenario.directional_bias.get(link.direction_at_to, 1.0)
            rate = max(0.03, base_rate_per_sec * bias)
            self._spawn_timers[link.id] -= dt
            if self._spawn_timers[link.id] <= 0.0:
                if len(self.vehicles) < 200:
                    self._spawn_vehicle_on_entry(link)
                mean_gap = 1.0 / rate
                self._spawn_timers[link.id] = self._demand_rng.uniform(0.65 * mean_gap, 1.35 * mean_gap)

        ped_rate_per_min = max(self.scenario.pedestrian_rate_per_min, self.region.pedestrian_rate_per_min)
        ped_rate_per_sec = (ped_rate_per_min / 60.0) * self.density_scale
        for iid, inst in self.network.intersections.items():
            for d, cw in inst.crosswalks.items():
                if cw.is_walk_active:
                    continue
                self._ped_timers[(iid, d)] -= dt
                if self._ped_timers[(iid, d)] <= 0.0:
                    cw.waiting_count = min(18, cw.waiting_count + 1)
                    mean_p = 1.0 / max(0.02, ped_rate_per_sec)
                    self._ped_timers[(iid, d)] = self._demand_rng.uniform(0.6 * mean_p, 1.4 * mean_p)
                if cw.waiting_count > 0:
                    cw.max_wait_time += dt
                    cw.total_wait_accumulated += cw.waiting_count * dt

        if self.scenario.auto_emergency_at_s is not None and not self._auto_em_dispatched:
            if self.sim_time >= self.scenario.auto_emergency_at_s:
                self._auto_em_dispatched = True
                self.dispatch_emergency(emergency_class=self.scenario.auto_emergency_class)

    def _idm_accel(
        self,
        v: Vehicle,
        desired_v: float,
        gap: Optional[float],
        leader_v: float,
        friction_factor: float,
    ) -> float:
        a_max = v.spec.max_accel
        b_comf = v.spec.comfort_decel * friction_factor
        v_ratio = min(1.8, v.speed / max(0.5, desired_v))
        free_term = 1.0 - (v_ratio ** 4)
        if gap is None:
            return a_max * free_term
        s0 = 2.0
        if v.v_class in EMERGENCY_CLASSES:
            t_headway = 1.05
        elif v.v_class == VehicleClass.AUTONOMOUS_VEHICLE:
            t_headway = 1.05
        elif v.v_class == VehicleClass.ELECTRIC_VEHICLE:
            t_headway = 1.25
        else:
            t_headway = 1.45 / max(0.65, math.sqrt(friction_factor))
        dv = v.speed - leader_v
        s_star = s0 + max(0.0, v.speed * t_headway + (v.speed * dv) / (2.0 * math.sqrt(a_max * b_comf)))
        eff_gap = max(0.25, gap)
        interact_term = (s_star / eff_gap) ** 2
        accel = a_max * (free_term - interact_term)
        return max(-b_comf * 1.65, min(a_max, accel))

    def _link_has_space_at_entry(self, link_id: str, lane_idx: int, needed_len: float) -> bool:
        for v in self.vehicles.values():
            if not v.in_intersection and not v.exited and v.current_link_id == link_id and v.lane_index == lane_idx:
                if v.distance_on_link - v.spec.length < needed_len:
                    return False
        return True

    def _choose_target_lane(self, out_link: RoadLink, next_turn: TurnIntent, current_lane: int) -> int:
        if out_link.lanes <= 1:
            return 0
        side = self.network.traffic_side
        curb_turn = TurnIntent.LEFT if side == TrafficSide.LHT else TurnIntent.RIGHT
        cross_turn = TurnIntent.RIGHT if side == TrafficSide.LHT else TurnIntent.LEFT
        median_lane = out_link.lanes - 1
        if next_turn == cross_turn:
            return median_lane
        if next_turn == curb_turn:
            return 0
        if out_link.lanes >= 3:
            if self._link_has_space_at_entry(out_link.id, 1, 10.0):
                return 1
            return 0 if self._link_has_space_at_entry(out_link.id, 0, 10.0) else 1
        # 2 lanes: keep straight vehicles off lane 1 when lane 1 has cross-turn blockers
        median_has_cross = any(
            (ov.route_turns and ov.route_turns[0] == cross_turn)
            for ov in self.vehicles.values()
            if not ov.in_intersection and not ov.exited and ov.current_link_id == out_link.id and ov.lane_index == median_lane
        )
        if median_has_cross:
            return 0
        if current_lane == 0:
            return 0
        return 0 if self._link_has_space_at_entry(out_link.id, 0, 12.0) else min(current_lane, out_link.lanes - 1)

    def _apply_cooperative_lane_changes(self) -> None:
        side = self.network.traffic_side
        cross_turn = TurnIntent.RIGHT if side == TrafficSide.LHT else TurnIntent.LEFT

        def _lane_clear_for(v: Vehicle, link_id: str, alt_lane: int) -> Tuple[bool, float]:
            nearest_ahead_d = 9999.0
            for av in self.vehicles.values():
                if av.exited or av.in_intersection or av.id == v.id:
                    continue
                if av.current_link_id != link_id or av.lane_index != alt_lane:
                    continue
                if av.distance_on_link >= v.distance_on_link:
                    if (av.distance_on_link - av.spec.length) - v.distance_on_link < 6.0:
                        return False, 0.0
                    if av.distance_on_link < nearest_ahead_d:
                        nearest_ahead_d = av.distance_on_link
                else:
                    if (v.distance_on_link - v.spec.length) - av.distance_on_link < 6.0:
                        return False, 0.0
            return True, nearest_ahead_d

        # Process emergency vehicles first, then front-most vehicles
        ordered = sorted(
            (v for v in self.vehicles.values() if not v.exited and not v.in_intersection),
            key=lambda veh: (0 if veh.v_class in EMERGENCY_CLASSES else 1, -veh.distance_on_link),
        )
        for v in ordered:
            link = self.network.links.get(v.current_link_id)
            if link is None or link.lanes <= 1:
                continue
            lane_idx = v.lane_index
            median_lane = link.lanes - 1

            # Case 1: Incident bypass
            if link.incident_active and link.incident_lane == lane_idx and 0.0 < (link.incident_pos - v.distance_on_link) < 65.0:
                alt_lane = (lane_idx + 1) % link.lanes
                ok, _ = _lane_clear_for(v, link.id, alt_lane)
                if ok:
                    v.lane_index = alt_lane
                continue

            # Case 2: Blocked straight vehicle / emergency vehicle behind stopped leader
            v_turn = v.route_turns[0] if v.route_turns else TurnIntent.STRAIGHT
            if v_turn != TurnIntent.STRAIGHT:
                continue

            # Find closest leader ahead on current lane
            leader: Optional[Vehicle] = None
            best_d = 9999.0
            for ov in self.vehicles.values():
                if ov.exited or ov.in_intersection or ov.id == v.id:
                    continue
                if ov.current_link_id == link.id and ov.lane_index == lane_idx and ov.distance_on_link > v.distance_on_link:
                    if ov.distance_on_link < best_d:
                        best_d = ov.distance_on_link
                        leader = ov
            if leader is None:
                continue

            gap_leader = (leader.distance_on_link - leader.spec.length) - v.distance_on_link
            leader_turn = leader.route_turns[0] if leader.route_turns else TurnIntent.STRAIGHT
            is_em = v.v_class in EMERGENCY_CLASSES
            incompatible_blocker = lane_idx == median_lane and leader_turn == cross_turn
            if gap_leader > 28.0:
                continue
            if not ((is_em and leader.speed < 3.0) or (incompatible_blocker and leader.speed < 1.5)):
                continue

            candidates: List[int] = []
            if lane_idx == median_lane:
                candidates.append(1 if link.lanes == 3 else 0)
                if link.lanes == 3:
                    candidates.append(0)
            elif is_em:
                for c in range(link.lanes):
                    if c != lane_idx:
                        candidates.append(c)

            for alt_lane in candidates:
                if link.incident_active and link.incident_lane == alt_lane and abs(link.incident_pos - v.distance_on_link) < 16.0:
                    continue
                if alt_lane == median_lane:
                    alt_has_cross = any(
                        (ov.route_turns and ov.route_turns[0] == cross_turn)
                        for ov in self.vehicles.values()
                        if not ov.exited and not ov.in_intersection and ov.current_link_id == link.id and ov.lane_index == alt_lane and ov.distance_on_link > v.distance_on_link
                    )
                    if alt_has_cross:
                        continue
                ok, ahead_d = _lane_clear_for(v, link.id, alt_lane)
                if ok and ahead_d > leader.distance_on_link + 10.0:
                    v.lane_index = alt_lane
                    break

    def _step_vehicles(self, dt: float, by_ll: Dict[Tuple[str, int], List[Vehicle]]) -> None:
        to_remove: List[str] = []
        w_phys = WEATHER_PROFILES[self.weather]
        speed_limit_mps = self.speed_limit_kmh / 3.6
        side = self.network.traffic_side

        for (link_id, lane_idx), lane_vehs in by_ll.items():
            link = self.network.links[link_id]
            stop_line_pos = link.length - 4.0

            for idx in range(len(lane_vehs) - 1, -1, -1):
                v = lane_vehs[idx]
                desired_v = min(v.spec.max_speed, speed_limit_mps) * w_phys.speed_factor
                if v.v_class in EMERGENCY_CLASSES:
                    desired_v = max(desired_v, v.spec.max_speed * max(0.75, w_phys.speed_factor))

                min_gap: Optional[float] = None
                obs_v = 0.0

                if idx + 1 < len(lane_vehs):
                    leader = lane_vehs[idx + 1]
                    gap_leader = (leader.distance_on_link - leader.spec.length) - v.distance_on_link
                    min_gap = gap_leader
                    obs_v = leader.speed

                if link.incident_active and link.incident_lane == lane_idx and v.distance_on_link < link.incident_pos:
                    gap_inc = (link.incident_pos - 4.0) - v.distance_on_link
                    if min_gap is None or gap_inc < min_gap:
                        min_gap = gap_inc
                        obs_v = 0.0

                entering_box_allowed = False
                if link.to_node in self.network.intersections and link.direction_at_to is not None:
                    inst = self.network.intersections[link.to_node]
                    turn = v.route_turns[0] if v.route_turns else TurnIntent.STRAIGHT
                    sig = movement_signal_color(inst, link.direction_at_to, turn, side)
                    dist_to_stop = stop_line_pos - v.distance_on_link

                    next_link_id = v.route_links[1] if len(v.route_links) > 1 else None
                    downstream_clear = True
                    if next_link_id and next_link_id in self.network.links:
                        nl = self.network.links[next_link_id]
                        if nl.is_internal:
                            nt = v.route_turns[1] if len(v.route_turns) > 1 else TurnIntent.STRAIGHT
                            next_lane = self._choose_target_lane(nl, nt, v.lane_index)
                            downstream_clear = self._link_has_space_at_entry(
                                next_link_id, next_lane, v.spec.length + 6.0
                            )

                    stopping_dist = (v.speed ** 2) / max(0.5, 2.0 * v.spec.comfort_decel * w_phys.friction_factor) + 2.0
                    must_stop = False
                    if inst.signal_fault_flash:
                        # Degraded flash: require stop/yield until speed <= 1.2 m/s and box empty
                        box_occ = any(ov.in_intersection == inst.id for ov in self.vehicles.values())
                        if dist_to_stop > 0.5 and (v.speed > 2.2 or box_occ):
                            must_stop = True
                        elif box_occ:
                            must_stop = True
                    elif sig == SignalColor.RED:
                        must_stop = True
                    elif sig == SignalColor.YELLOW and dist_to_stop > max(4.0, stopping_dist * 0.75):
                        must_stop = True
                    elif not downstream_clear and dist_to_stop > 0.0:
                        must_stop = True

                    if must_stop and dist_to_stop >= -1.0:
                        stop_gap = max(0.05, dist_to_stop)
                        if min_gap is None or stop_gap < min_gap:
                            min_gap = stop_gap
                            obs_v = 0.0
                    elif (inst.signal_fault_flash or sig in (SignalColor.GREEN, SignalColor.YELLOW)) and downstream_clear:
                        entering_box_allowed = True

                prev_dist = v.distance_on_link
                accel = self._idm_accel(v, desired_v, min_gap, obs_v, w_phys.friction_factor)
                v.accel = accel
                new_speed = max(0.0, min(desired_v, v.speed + accel * dt))
                dx = ((v.speed + new_speed) * 0.5) * dt
                new_dist = prev_dist + dx

                if idx + 1 < len(lane_vehs):
                    leader = lane_vehs[idx + 1]
                    max_allowed = leader.distance_on_link - leader.spec.length - 1.6
                    if new_dist > max_allowed:
                        new_dist = max(prev_dist, max_allowed)
                        new_speed = min(new_speed, leader.speed)
                if link.incident_active and link.incident_lane == lane_idx and prev_dist < link.incident_pos:
                    max_inc = link.incident_pos - 4.2
                    if new_dist > max_inc:
                        new_dist = max(prev_dist, max_inc)
                        new_speed = 0.0

                v.speed = new_speed
                v.distance_on_link = new_dist
                v.stopped = v.speed < 0.8
                if v.stopped:
                    v.waiting_time += dt

                if link.is_exit and v.distance_on_link >= link.length:
                    v.exited = True
                    v.exit_time = self.sim_time
                    to_remove.append(v.id)
                    continue

                if (
                    link.to_node in self.network.intersections
                    and v.distance_on_link >= link.length
                    and entering_box_allowed
                ):
                    turn = v.route_turns[0] if v.route_turns else TurnIntent.STRAIGHT
                    next_link_id = v.route_links[1] if len(v.route_links) > 1 else None
                    if next_link_id is None:
                        nl = self.network.next_link_for_turn(link.to_node, link.direction_at_to, turn)  # type: ignore[arg-type]
                        next_link_id = nl.id if nl else None
                    if next_link_id is None:
                        v.exited = True
                        v.exit_time = self.sim_time
                        to_remove.append(v.id)
                        continue
                    nl_obj = self.network.links[next_link_id]
                    nt = v.route_turns[1] if len(v.route_turns) > 1 else TurnIntent.STRAIGHT
                    next_lane = self._choose_target_lane(nl_obj, nt, v.lane_index)
                    v.in_intersection = link.to_node
                    v.intersection_progress = 0.0
                    v.intersection_entry_dir = link.direction_at_to
                    v.intersection_turn = turn
                    v.intersection_target_link = next_link_id
                    v.intersection_target_lane = next_lane
                elif link.to_node in self.network.intersections and v.distance_on_link > link.length and not entering_box_allowed:
                    hold_pos = stop_line_pos if prev_dist <= stop_line_pos else max(prev_dist, link.length - 0.05)
                    v.distance_on_link = min(v.distance_on_link, hold_pos)
                    v.speed = 0.0

                wx, wy = self.network.lane_world_point(link, v.lane_index, v.distance_on_link)
                hx, hy = link.heading_vec
                v.world_x = wx
                v.world_y = wy
                v.heading_rad = math.atan2(hy, hx)

        # Step vehicles inside intersection boxes
        for v in list(self.vehicles.values()):
            if v.exited or not v.in_intersection:
                continue
            inst = self.network.intersections[v.in_intersection]
            in_link = self.network.links[v.current_link_id]
            out_link_id = v.intersection_target_link
            if not out_link_id or out_link_id not in self.network.links:
                v.exited = True
                to_remove.append(v.id)
                continue
            out_link = self.network.links[out_link_id]

            p0 = self.network.lane_world_point(in_link, v.lane_index, in_link.length)
            p2 = self.network.lane_world_point(out_link, v.intersection_target_lane, 0.0)
            hx1, hy1 = in_link.heading_vec
            hx2, hy2 = out_link.heading_vec
            if v.intersection_turn == TurnIntent.STRAIGHT:
                p1 = ((p0[0] + p2[0]) * 0.5, (p0[1] + p2[1]) * 0.5)
                arc_len = math.hypot(p2[0] - p0[0], p2[1] - p0[1])
            else:
                p1 = (p0[0] + hx1 * inst.box_half_size, p0[1] + hy1 * inst.box_half_size)
                arc_len = (
                    math.hypot(p1[0] - p0[0], p1[1] - p0[1])
                    + math.hypot(p2[0] - p1[0], p2[1] - p1[1])
                ) * 0.88
            arc_len = max(18.0, arc_len)

            target_box_v = min(v.spec.max_speed, 11.5 if v.intersection_turn != TurnIntent.STRAIGHT else v.spec.max_speed) * w_phys.speed_factor
            v.speed = min(target_box_v, max(5.0, v.speed + v.spec.max_accel * dt))
            v.intersection_progress += (v.speed * dt) / arc_len

            if v.intersection_progress >= 1.0:
                min_rear = min(
                    (
                        ov.distance_on_link - ov.spec.length
                        for ov in self.vehicles.values()
                        if not ov.exited
                        and not ov.in_intersection
                        and ov.current_link_id == out_link.id
                        and ov.lane_index == v.intersection_target_lane
                    ),
                    default=999.0,
                )
                if min_rear < 3.6:
                    v.intersection_progress = 0.98
                    v.speed = 0.0
                    v.world_x, v.world_y = p2
                    v.heading_rad = math.atan2(hy2, hx2)
                    continue
                v.in_intersection = None
                v.intersection_progress = 0.0
                if len(v.route_links) > 1:
                    v.route_links.pop(0)
                if v.route_turns:
                    v.route_turns.pop(0)
                v.current_link_id = out_link.id
                v.lane_index = v.intersection_target_lane
                v.distance_on_link = 2.0
                wx, wy = self.network.lane_world_point(out_link, v.lane_index, v.distance_on_link)
                v.world_x = wx
                v.world_y = wy
                v.heading_rad = math.atan2(hy2, hx2)
            else:
                t = v.intersection_progress
                mt = 1.0 - t
                v.world_x = mt * mt * p0[0] + 2 * mt * t * p1[0] + t * t * p2[0]
                v.world_y = mt * mt * p0[1] + 2 * mt * t * p1[1] + t * t * p2[1]
                dx_dt = 2 * mt * (p1[0] - p0[0]) + 2 * t * (p2[0] - p1[0])
                dy_dt = 2 * mt * (p1[1] - p0[1]) + 2 * t * (p2[1] - p1[1])
                if abs(dx_dt) + abs(dy_dt) > 1e-5:
                    v.heading_rad = math.atan2(dy_dt, dx_dt)

        for vid in to_remove:
            v = self.vehicles.pop(vid, None)
            if v is not None:
                self.total_exited += 1
                self.total_waiting_time_exited += v.waiting_time
                travel_t = (v.exit_time or self.sim_time) - v.spawn_time
                self.total_travel_time_exited += travel_t
                if v.v_class in EMERGENCY_CLASSES:
                    self.emergency_delays.append(v.waiting_time)
                self.exited_vehicles.append(v)
                if len(self.exited_vehicles) > 400:
                    self.exited_vehicles = self.exited_vehicles[-400:]

    def step(self, dt: Optional[float] = None) -> None:
        step_dt = dt if dt is not None else self.dt
        self.sim_time += step_dt
        self.total_ticks += 1

        self._update_spawners(step_dt)
        self._apply_cooperative_lane_changes()
        by_ll, in_box = self._group_vehicles_by_link_lane()
        if sum(in_box.values()) > 0:
            self.box_active_ticks += 1

        self.emergency.update(self.sim_time, list(self.vehicles.values()))

        # Extend yellow interval slightly in wet/low-friction weather or high-speed roads
        yellow_s = YELLOW_CLEARANCE_S + (0.6 if self.weather in (WeatherCondition.HEAVY_RAIN, WeatherCondition.FLOODED_ROAD) else 0.0)
        if self.speed_limit_kmh >= 75.0:
            yellow_s += 1.0
        self.controller.step(step_dt, self.sim_time, by_ll, in_box, yellow_s=yellow_s)

        self._step_vehicles(step_dt, by_ll)

        by_ll_after, _ = self._group_vehicles_by_link_lane()
        self.safety.evaluate(self.sim_time, by_ll_after, list(self.vehicles.values()))

        total_queued = sum(1 for v in self.vehicles.values() if v.stopped)
        if total_queued > self.max_queue_observed:
            self.max_queue_observed = total_queued

        if self.sim_time - self._last_history_t >= 2.0:
            self._last_history_t = self.sim_time
            metrics = self.compute_metrics()
            self.history.append({
                "t": round(self.sim_time, 1),
                "avg_wait": metrics["avg_wait_time_s"],
                "queued": metrics["total_queued_vehicles"],
                "throughput": metrics["throughput_veh_per_hr"],
                "ped_avg_wait": metrics["ped_avg_wait_s"],
            })
            if len(self.history) > 120:
                self.history = self.history[-120:]

    def compute_metrics(self) -> Dict[str, float]:
        active = list(self.vehicles.values())
        queued_now = sum(1 for v in active if v.stopped)

        total_wait = self.total_waiting_time_exited + sum(v.waiting_time for v in active)
        total_count = max(1, self.total_exited + len(active))
        avg_wait = total_wait / total_count

        avg_travel = (
            self.total_travel_time_exited / self.total_exited
            if self.total_exited > 0
            else (sum(self.sim_time - v.spawn_time for v in active) / max(1, len(active)))
        )

        ped_served = sum(cw.total_served for inst in self.network.intersections.values() for cw in inst.crosswalks.values())
        ped_waiting = sum(cw.waiting_count for inst in self.network.intersections.values() for cw in inst.crosswalks.values())
        ped_wait_acc = sum(cw.total_wait_accumulated for inst in self.network.intersections.values() for cw in inst.crosswalks.values())
        ped_avg_wait = ped_wait_acc / max(1, ped_served + ped_waiting)

        throughput_vph = (self.total_exited / max(5.0, self.sim_time)) * 3600.0
        em_delay = (
            sum(self.emergency_delays) / len(self.emergency_delays)
            if self.emergency_delays
            else sum(v.waiting_time for v in active if v.v_class in EMERGENCY_CLASSES)
        )

        ze_count = sum(1 for v in active if v.spec.is_zero_emission)
        v2i_count = sum(1 for v in active if v.v_class in CONNECTED_CLASSES)
        utilization_pct = (self.box_active_ticks / max(1, self.total_ticks)) * 100.0
        switches_per_min = (self.controller.phase_switches_count / max(10.0, self.sim_time)) * 60.0

        return {
            "sim_time_s": round(self.sim_time, 1),
            "active_vehicles": len(active),
            "total_queued_vehicles": queued_now,
            "max_queue_observed": self.max_queue_observed,
            "total_exited": self.total_exited,
            "throughput_veh_per_hr": round(throughput_vph, 1),
            "avg_wait_time_s": round(avg_wait, 2),
            "avg_travel_time_s": round(avg_travel, 2),
            "ped_avg_wait_s": round(ped_avg_wait, 2),
            "emergency_delay_s": round(em_delay, 2),
            "spillback_events": self.safety.spillback_events_count,
            "ttc_warnings": self.safety.ttc_warnings_count,
            "intersection_utilization_pct": round(utilization_pct, 1),
            "signal_switches_per_min": round(switches_per_min, 2),
            "zero_emission_share_pct": round((ze_count / max(1, len(active))) * 100.0, 1),
            "v2i_connected_share_pct": round((v2i_count / max(1, len(active))) * 100.0, 1),
        }

    def get_snapshot(self) -> Dict:
        by_ll, _ = self._group_vehicles_by_link_lane()
        side = self.network.traffic_side
        w_phys = WEATHER_PROFILES[self.weather]

        intersections_out = []
        for iid, inst in self.network.intersections.items():
            signals = {}
            queues = {}
            for d in Direction:
                signals[d.value] = {
                    "through": approach_display_color(inst, d, side).value,
                    "left": approach_left_color(inst, d, side).value,
                    "ped_walk": inst.crosswalks[d].is_walk_active,
                    "ped_waiting": inst.crosswalks[d].waiting_count,
                }
                in_link = self.network.incoming_by_node_dir.get((iid, d))
                q_cnt = 0
                if in_link:
                    for l_idx in range(in_link.lanes):
                        q_cnt += sum(1 for v in by_ll.get((in_link.id, l_idx), []) if v.speed < 2.2)
                queues[d.value] = q_cnt

            intersections_out.append({
                "id": inst.id,
                "name": inst.name,
                "x": inst.x,
                "y": inst.y,
                "box_half_size": inst.box_half_size,
                "active_phase": inst.active_phase.value,
                "in_yellow": inst.in_yellow,
                "in_all_red": inst.in_all_red,
                "signal_fault_flash": inst.signal_fault_flash,
                "phase_elapsed": round(inst.phase_elapsed, 1),
                "phase_target": round(inst.phase_target_duration, 1),
                "emergency_preempt": inst.emergency_preempt_active,
                "emergency_vehicle_id": inst.emergency_vehicle_id,
                "signals": signals,
                "queues": queues,
                "pressures": inst.phase_pressure_snapshot,
                "last_reason": inst.last_decision_reason,
            })

        links_out = []
        for lid, link in self.network.links.items():
            vehs_on_link = []
            for l_idx in range(link.lanes):
                vehs_on_link.extend(by_ll.get((lid, l_idx), []))
            occ_len = sum(v.spec.length + 2.0 for v in vehs_on_link)
            density = min(1.0, occ_len / (link.length * link.lanes))
            avg_spd = sum(v.speed for v in vehs_on_link) / len(vehs_on_link) if vehs_on_link else 13.5
            links_out.append({
                "id": link.id,
                "from_node": link.from_node,
                "to_node": link.to_node,
                "start_pos": link.start_pos,
                "end_pos": link.end_pos,
                "length": round(link.length, 1),
                "lanes": link.lanes,
                "is_internal": link.is_internal,
                "is_entry": link.is_entry,
                "is_exit": link.is_exit,
                "vehicle_count": len(vehs_on_link),
                "density": round(density, 3),
                "avg_speed": round(avg_spd, 1),
                "incident_active": link.incident_active,
                "incident_lane": link.incident_lane,
                "incident_pos": round(link.incident_pos, 1),
                "incident_reason": link.incident_reason,
                "incident_kind": link.incident_kind,
            })

        vehicles_out = [
            {
                "id": v.id,
                "v_class": v.v_class.value,
                "x": round(v.world_x, 2),
                "y": round(v.world_y, 2),
                "heading": round(v.heading_rad, 3),
                "length": v.spec.length,
                "width": v.spec.width,
                "speed": round(v.speed, 1),
                "waiting_time": round(v.waiting_time, 1),
                "stopped": v.stopped,
                "link_id": v.current_link_id,
                "in_intersection": v.in_intersection,
            }
            for v in self.vehicles.values()
            if not v.exited
        ]

        decisions_out = [
            {
                "id": d.id,
                "timestamp": d.timestamp,
                "intersection_id": d.intersection_id,
                "prev_phase": d.prev_phase,
                "selected_phase": d.selected_phase,
                "trigger_type": d.trigger_type,
                "queue_measurements": d.queue_measurements,
                "waiting_times": d.waiting_times,
                "pressure_scores": d.pressure_scores,
                "safety_constraints": d.safety_constraints,
                "reason": d.reason,
            }
            for d in reversed(self.controller.decisions[-25:])
        ]

        alerts_out = [
            {
                "id": a.id,
                "timestamp": a.timestamp,
                "intersection_id": a.intersection_id,
                "link_id": a.link_id,
                "severity": a.severity.value,
                "category": a.category.value,
                "classification": a.classification,
                "ttc_seconds": a.ttc_seconds,
                "message": a.message,
            }
            for a in reversed(self.safety.recent_alerts[-25:])
        ]

        return {
            "mode": self.mode.value,
            "scenario_id": self.scenario_id,
            "scenario_name": self.scenario.name,
            "scenario_category": self.scenario.category,
            "density_scale": round(self.density_scale, 2),
            "geography": {
                "region_id": self.region.id,
                "region_name": self.region.name,
                "country": self.region.country,
                "city": self.region.city,
                "traffic_side": self.traffic_side.value,
                "topology": self.topology.value,
                "lanes_per_direction": self.lanes_per_direction,
                "speed_limit_kmh": self.speed_limit_kmh,
                "has_cycle_lanes": self.region.has_cycle_lanes,
                "deployment_context": self.deployment_context.value,
                "calibration_note": self.region.calibration_note,
            },
            "weather": {
                "condition": self.weather.value,
                "label": w_phys.label,
                "friction_factor": w_phys.friction_factor,
                "speed_factor": w_phys.speed_factor,
                "visibility_m": w_phys.visibility_m,
                "risk_note": w_phys.risk_note,
            },
            "metrics": self.compute_metrics(),
            "intersections": intersections_out,
            "links": links_out,
            "vehicles": vehicles_out,
            "emergency_corridor": {
                "active": self.emergency.active_vehicle_id is not None,
                "vehicle_id": self.emergency.active_vehicle_id,
                "nodes": self.emergency.active_corridor_nodes,
                "links": self.emergency.active_corridor_links,
            },
            "decisions": decisions_out,
            "alerts": alerts_out,
            "history": self.history[-60:],
        }
