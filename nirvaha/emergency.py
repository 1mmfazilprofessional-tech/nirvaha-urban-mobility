"""Emergency Vehicle Corridor Routing & Safe Preemption Coordinator."""

from __future__ import annotations

from typing import List, Optional, Tuple

from .geo import TrafficSide
from .models import (
    AlertCategory,
    AlertSeverity,
    Direction,
    EMERGENCY_CLASSES,
    PhaseId,
    TurnIntent,
    Vehicle,
)
from .network import RoadNetwork
from .safety import SafetyMonitor, get_phase_permitted_vehicles


def required_phase_for_movement(
    approach: Direction,
    turn: TurnIntent,
    traffic_side: TrafficSide = TrafficSide.RHT,
) -> PhaseId:
    protected_turn = TurnIntent.RIGHT if traffic_side == TrafficSide.LHT else TurnIntent.LEFT
    if approach in (Direction.NORTH, Direction.SOUTH):
        return PhaseId.NS_LEFT if turn == protected_turn else PhaseId.NS_THROUGH
    return PhaseId.EW_LEFT if turn == protected_turn else PhaseId.EW_THROUGH


class EmergencyCoordinator:
    """Computes shortest-path corridors and activates lookahead signal preemption."""

    def __init__(self, network: RoadNetwork, safety: SafetyMonitor) -> None:
        self.network = network
        self.safety = safety
        self.active_corridor_nodes: List[str] = []
        self.active_corridor_links: List[str] = []
        self.active_vehicle_id: Optional[str] = None

    def plan_route(
        self, start_entry_link_id: str, exit_intersection_id: str, exit_side: Direction
    ) -> Tuple[List[str], List[TurnIntent], List[str]]:
        start_link = self.network.links[start_entry_link_id]
        start_node = start_link.to_node
        if exit_intersection_id not in self.network.intersections:
            # Fallback to final intersection in current topology
            exit_intersection_id = list(self.network.intersections.keys())[-1]
        intersections = self.network.shortest_intersection_path(start_node, exit_intersection_id)

        route_links: List[str] = [start_entry_link_id]
        for i in range(len(intersections) - 1):
            u, v = intersections[i], intersections[i + 1]
            internal_id = f"{u}_to_{v}"
            if internal_id in self.network.links:
                route_links.append(internal_id)

        exit_link = self.network.outgoing_by_node_dir.get((exit_intersection_id, exit_side))
        if exit_link is None:
            for (nid, _d), lnk in self.network.outgoing_by_node_dir.items():
                if nid == exit_intersection_id and lnk.is_exit:
                    exit_link = lnk
                    break
        if exit_link is not None:
            route_links.append(exit_link.id)

        turns: List[TurnIntent] = []
        for i in range(len(route_links) - 1):
            in_l = self.network.links[route_links[i]]
            out_l = self.network.links[route_links[i + 1]]
            turns.append(self.network.turn_between_links(in_l, out_l))

        return route_links, turns, intersections

    def _effective_phase_with_lane_clear(
        self,
        em: Vehicle,
        link_id: str,
        approach: Direction,
        em_req_phase: PhaseId,
        side: TrafficSide,
        vehicles: List[Vehicle],
    ) -> PhaseId:
        """If an incompatible-turn leader sits ahead of em in the same lane, discharge it first."""
        phase_table = get_phase_permitted_vehicles(side)
        allowed = phase_table.get(em_req_phase, frozenset())
        ahead = [
            v
            for v in vehicles
            if not v.exited
            and not v.in_intersection
            and v.current_link_id == link_id
            and v.lane_index == em.lane_index
            and v.distance_on_link > em.distance_on_link
        ]
        ahead.sort(key=lambda veh: veh.distance_on_link, reverse=True)
        for leader in ahead:
            leader_turn = leader.route_turns[0] if leader.route_turns else TurnIntent.STRAIGHT
            if (approach, leader_turn) not in allowed:
                return required_phase_for_movement(approach, leader_turn, side)
        return em_req_phase

    def update(self, sim_time: float, vehicles: List[Vehicle]) -> None:
        for inst in self.network.intersections.values():
            inst.emergency_preempt_active = False
            inst.emergency_vehicle_id = None
            inst.emergency_target_phase = None

        emergencies = [v for v in vehicles if v.v_class in EMERGENCY_CLASSES and not v.exited]
        if not emergencies:
            self.active_corridor_nodes = []
            self.active_corridor_links = []
            self.active_vehicle_id = None
            return

        em = emergencies[0]
        side = self.network.traffic_side
        self.active_vehicle_id = em.id
        self.active_corridor_links = list(em.route_links)
        self.active_corridor_nodes = list(em.emergency_target_intersections)

        if em.in_intersection and em.in_intersection in self.network.intersections:
            inst = self.network.intersections[em.in_intersection]
            if em.intersection_entry_dir and em.intersection_turn:
                req_phase = required_phase_for_movement(
                    em.intersection_entry_dir, em.intersection_turn, side
                )
                inst.emergency_preempt_active = True
                inst.emergency_vehicle_id = em.id
                inst.emergency_target_phase = req_phase

        lookahead_dist = 0.0
        for idx, lid in enumerate(em.route_links):
            link = self.network.links[lid]
            if idx == 0 and not em.in_intersection:
                rem = max(0.0, link.length - em.distance_on_link)
            elif idx == 0 and em.in_intersection:
                continue
            else:
                rem = link.length
            lookahead_dist += rem

            if link.to_node in self.network.intersections and link.direction_at_to is not None:
                inst = self.network.intersections[link.to_node]
                if lookahead_dist <= 340.0 and idx < len(em.route_turns):
                    turn = em.route_turns[idx]
                    em_req_phase = required_phase_for_movement(link.direction_at_to, turn, side)
                    if idx == 0 and not em.in_intersection:
                        req_phase = self._effective_phase_with_lane_clear(
                            em, lid, link.direction_at_to, em_req_phase, side, vehicles
                        )
                    else:
                        req_phase = em_req_phase
                    if not inst.emergency_preempt_active:
                        inst.emergency_preempt_active = True
                        inst.emergency_vehicle_id = em.id
                        inst.emergency_target_phase = req_phase
                        self.safety._emit_alert(
                            sim_time,
                            f"em_preempt_{em.id}_{inst.id}",
                            12.0,
                            inst.id,
                            lid,
                            AlertSeverity.INFO,
                            AlertCategory.EMERGENCY_PREEMPTION,
                            "SAFETY_INTERLOCK",
                            None,
                            f"Emergency corridor active at {inst.id} for {em.id} ({em.v_class.value}): preparing {req_phase.value} with safe clearance.",
                        )
                if lookahead_dist > 340.0:
                    break
