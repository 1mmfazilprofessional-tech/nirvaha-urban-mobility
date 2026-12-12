"""Deterministic Signal Conflict Matrix, Timing Invariants, and Road Safety Engine."""

from __future__ import annotations

from typing import Dict, FrozenSet, List, Optional, Set, Tuple

from .geo import TrafficSide
from .models import (
    AlertCategory,
    AlertSeverity,
    Direction,
    IntersectionState,
    PhaseId,
    SafetyAlert,
    SignalColor,
    TurnIntent,
    Vehicle,
)
from .network import RoadNetwork

MIN_GREEN_S = 8.0
EMERGENCY_MIN_GREEN_S = 4.0
MAX_GREEN_S = 42.0
YELLOW_CLEARANCE_S = 3.0
ALL_RED_CLEARANCE_S = 2.0
PEDESTRIAN_WALK_S = 10.0

Movement = Tuple[Direction, TurnIntent]

# Right-Hand Traffic default (curb turn = RIGHT, protected cross turn = LEFT)
PHASE_PERMITTED_VEHICLES: Dict[PhaseId, FrozenSet[Movement]] = {
    PhaseId.NS_THROUGH: frozenset({
        (Direction.NORTH, TurnIntent.STRAIGHT),
        (Direction.NORTH, TurnIntent.RIGHT),
        (Direction.SOUTH, TurnIntent.STRAIGHT),
        (Direction.SOUTH, TurnIntent.RIGHT),
    }),
    PhaseId.NS_LEFT: frozenset({
        (Direction.NORTH, TurnIntent.LEFT),
        (Direction.SOUTH, TurnIntent.LEFT),
    }),
    PhaseId.EW_THROUGH: frozenset({
        (Direction.EAST, TurnIntent.STRAIGHT),
        (Direction.EAST, TurnIntent.RIGHT),
        (Direction.WEST, TurnIntent.STRAIGHT),
        (Direction.WEST, TurnIntent.RIGHT),
    }),
    PhaseId.EW_LEFT: frozenset({
        (Direction.EAST, TurnIntent.LEFT),
        (Direction.WEST, TurnIntent.LEFT),
    }),
    PhaseId.PEDESTRIAN_ALL: frozenset(),
    PhaseId.ALL_RED: frozenset(),
}

# Left-Hand Traffic equivalent (curb turn = LEFT, protected cross turn = RIGHT under NS_LEFT/EW_LEFT slots)
PHASE_PERMITTED_VEHICLES_LHT: Dict[PhaseId, FrozenSet[Movement]] = {
    PhaseId.NS_THROUGH: frozenset({
        (Direction.NORTH, TurnIntent.STRAIGHT),
        (Direction.NORTH, TurnIntent.LEFT),
        (Direction.SOUTH, TurnIntent.STRAIGHT),
        (Direction.SOUTH, TurnIntent.LEFT),
    }),
    PhaseId.NS_LEFT: frozenset({
        (Direction.NORTH, TurnIntent.RIGHT),
        (Direction.SOUTH, TurnIntent.RIGHT),
    }),
    PhaseId.EW_THROUGH: frozenset({
        (Direction.EAST, TurnIntent.STRAIGHT),
        (Direction.EAST, TurnIntent.LEFT),
        (Direction.WEST, TurnIntent.STRAIGHT),
        (Direction.WEST, TurnIntent.LEFT),
    }),
    PhaseId.EW_LEFT: frozenset({
        (Direction.EAST, TurnIntent.RIGHT),
        (Direction.WEST, TurnIntent.RIGHT),
    }),
    PhaseId.PEDESTRIAN_ALL: frozenset(),
    PhaseId.ALL_RED: frozenset(),
}

PHASE_PERMITTED_PEDESTRIANS: Dict[PhaseId, FrozenSet[Direction]] = {
    PhaseId.NS_THROUGH: frozenset(),
    PhaseId.NS_LEFT: frozenset(),
    PhaseId.EW_THROUGH: frozenset(),
    PhaseId.EW_LEFT: frozenset(),
    PhaseId.PEDESTRIAN_ALL: frozenset({
        Direction.NORTH,
        Direction.EAST,
        Direction.SOUTH,
        Direction.WEST,
    }),
    PhaseId.ALL_RED: frozenset(),
}


def get_phase_permitted_vehicles(traffic_side: TrafficSide = TrafficSide.RHT) -> Dict[PhaseId, FrozenSet[Movement]]:
    return PHASE_PERMITTED_VEHICLES_LHT if traffic_side == TrafficSide.LHT else PHASE_PERMITTED_VEHICLES


def _build_conflict_matrix(table: Dict[PhaseId, FrozenSet[Movement]]) -> Dict[Movement, Set[Movement]]:
    all_movements: List[Movement] = [(d, t) for d in Direction for t in TurnIntent]
    conflicts: Dict[Movement, Set[Movement]] = {m: set() for m in all_movements}
    for m1 in all_movements:
        for m2 in all_movements:
            if m1 == m2:
                continue
            compatible = any(m1 in allowed and m2 in allowed for allowed in table.values())
            if not compatible:
                conflicts[m1].add(m2)
    return conflicts


MOVEMENT_CONFLICT_MATRIX: Dict[Movement, Set[Movement]] = _build_conflict_matrix(PHASE_PERMITTED_VEHICLES)
MOVEMENT_CONFLICT_MATRIX_LHT: Dict[Movement, Set[Movement]] = _build_conflict_matrix(PHASE_PERMITTED_VEHICLES_LHT)


def movement_signal_color(
    inst: IntersectionState,
    approach: Direction,
    turn: TurnIntent,
    traffic_side: TrafficSide = TrafficSide.RHT,
) -> SignalColor:
    if inst.signal_fault_flash:
        return SignalColor.YELLOW
    if inst.in_all_red or inst.active_phase in (PhaseId.ALL_RED, PhaseId.PEDESTRIAN_ALL):
        return SignalColor.RED
    table = get_phase_permitted_vehicles(traffic_side)
    allowed = table.get(inst.active_phase, frozenset())
    if (approach, turn) in allowed:
        return SignalColor.YELLOW if inst.in_yellow else SignalColor.GREEN
    return SignalColor.RED


def approach_display_color(
    inst: IntersectionState, approach: Direction, traffic_side: TrafficSide = TrafficSide.RHT
) -> SignalColor:
    return movement_signal_color(inst, approach, TurnIntent.STRAIGHT, traffic_side)


def approach_left_color(
    inst: IntersectionState, approach: Direction, traffic_side: TrafficSide = TrafficSide.RHT
) -> SignalColor:
    cross_turn = TurnIntent.RIGHT if traffic_side == TrafficSide.LHT else TurnIntent.LEFT
    return movement_signal_color(inst, approach, cross_turn, traffic_side)


def verify_phase_conflict_free(
    phase: PhaseId, traffic_side: TrafficSide = TrafficSide.RHT
) -> bool:
    table = get_phase_permitted_vehicles(traffic_side)
    cmat = MOVEMENT_CONFLICT_MATRIX_LHT if traffic_side == TrafficSide.LHT else MOVEMENT_CONFLICT_MATRIX
    vehs = table.get(phase, frozenset())
    peds = PHASE_PERMITTED_PEDESTRIANS.get(phase, frozenset())
    if vehs and peds:
        return False
    for m1 in vehs:
        for m2 in vehs:
            if m2 in cmat.get(m1, set()):
                return False
    return True


class SafetyMonitor:
    """Deterministic road safety & conflict monitoring engine."""

    def __init__(self, network: RoadNetwork) -> None:
        self.network = network
        self._alert_seq = 0
        self._cooldowns: Dict[str, float] = {}
        self.recent_alerts: List[SafetyAlert] = []
        self.spillback_events_count = 0
        self.ttc_warnings_count = 0
        self.stop_line_violations_count = 0

        for side in (TrafficSide.RHT, TrafficSide.LHT):
            for phase in PhaseId:
                if not verify_phase_conflict_free(phase, side):
                    raise RuntimeError(f"Conflict matrix violation detected in phase {phase} ({side})")

    def _emit_alert(
        self,
        sim_time: float,
        cooldown_key: str,
        cooldown_sec: float,
        intersection_id: str,
        link_id: str,
        severity: AlertSeverity,
        category: AlertCategory,
        classification: str,
        ttc: Optional[float],
        message: str,
    ) -> Optional[SafetyAlert]:
        last = self._cooldowns.get(cooldown_key, -999.0)
        if sim_time - last < cooldown_sec:
            return None
        self._cooldowns[cooldown_key] = sim_time
        self._alert_seq += 1
        alert = SafetyAlert(
            id=self._alert_seq,
            timestamp=round(sim_time, 2),
            intersection_id=intersection_id,
            link_id=link_id,
            severity=severity,
            category=category,
            classification=classification,
            ttc_seconds=round(ttc, 2) if ttc is not None else None,
            message=message,
        )
        self.recent_alerts.append(alert)
        if len(self.recent_alerts) > 140:
            self.recent_alerts = self.recent_alerts[-140:]
        return alert

    def evaluate(
        self,
        sim_time: float,
        vehicles_by_link_lane: Dict[Tuple[str, int], List[Vehicle]],
        all_vehicles: List[Vehicle],
    ) -> List[SafetyAlert]:
        new_alerts: List[SafetyAlert] = []
        side = self.network.traffic_side

        for iid, inst in self.network.intersections.items():
            if inst.signal_fault_flash:
                a = self._emit_alert(
                    sim_time,
                    f"fault_{iid}",
                    12.0,
                    iid,
                    "SIGNAL_CABINET",
                    AlertSeverity.CRITICAL,
                    AlertCategory.INTERSECTION_FAULT,
                    "VERIFIED_INCIDENT",
                    None,
                    f"Intersection {iid} in degraded all-way amber caution flash — vehicles yielding safely.",
                )
                if a:
                    new_alerts.append(a)

        # 1. Time-to-Collision (TTC) proximity analysis along lanes
        for (link_id, lane_idx), lane_vehs in vehicles_by_link_lane.items():
            if len(lane_vehs) < 2:
                continue
            link = self.network.links[link_id]
            for i in range(len(lane_vehs) - 1):
                follower = lane_vehs[i]
                leader = lane_vehs[i + 1]
                gap = (leader.distance_on_link - leader.spec.length) - follower.distance_on_link
                rel_v = follower.speed - leader.speed
                if rel_v > 0.6 and gap > 0.0:
                    ttc = gap / rel_v
                    if ttc < 1.3:
                        a = self._emit_alert(
                            sim_time,
                            f"ttc_{link_id}_{lane_idx}",
                            4.0,
                            link.to_node if link.to_node in self.network.intersections else link.from_node,
                            link_id,
                            AlertSeverity.CRITICAL,
                            AlertCategory.TTC_PROXIMITY,
                            "SIMULATED_RISK_INDICATOR",
                            ttc,
                            f"Critical closing headway on {link_id} L{lane_idx}: TTC {ttc:.2f}s ({follower.id} -> {leader.id})",
                        )
                        if a:
                            self.ttc_warnings_count += 1
                            new_alerts.append(a)
                    elif ttc < 2.2:
                        a = self._emit_alert(
                            sim_time,
                            f"ttc_{link_id}_{lane_idx}",
                            5.0,
                            link.to_node if link.to_node in self.network.intersections else link.from_node,
                            link_id,
                            AlertSeverity.WARNING,
                            AlertCategory.TTC_PROXIMITY,
                            "SIMULATED_RISK_INDICATOR",
                            ttc,
                            f"Elevated braking demand on {link_id} L{lane_idx}: TTC {ttc:.2f}s",
                        )
                        if a:
                            self.ttc_warnings_count += 1
                            new_alerts.append(a)

        # 2. Stop-line monitoring & red-signal encroachment check
        for v in all_vehicles:
            if v.in_intersection or v.exited:
                continue
            link = self.network.links[v.current_link_id]
            if link.to_node not in self.network.intersections or link.direction_at_to is None:
                continue
            inst = self.network.intersections[link.to_node]
            turn = v.route_turns[0] if v.route_turns else TurnIntent.STRAIGHT
            sig = movement_signal_color(inst, link.direction_at_to, turn, side)
            stop_line = link.length - 4.0
            if sig == SignalColor.RED and v.distance_on_link > stop_line + 0.8 and v.speed > 1.0:
                a = self._emit_alert(
                    sim_time,
                    f"stopline_{v.id}_{inst.id}",
                    6.0,
                    inst.id,
                    link.id,
                    AlertSeverity.WARNING,
                    AlertCategory.STOP_LINE_ENCROACHMENT,
                    "SIMULATED_RISK_INDICATOR",
                    None,
                    f"Stop-line buffer encroachment by {v.id} at {inst.id} ({link.direction_at_to.value} approach) — safety interlock holding box",
                )
                if a:
                    self.stop_line_violations_count += 1
                    new_alerts.append(a)

        # 3. Queue spillback warnings on internal arterial links & active incidents
        for link in self.network.links.values():
            if link.incident_active:
                a = self._emit_alert(
                    sim_time,
                    f"incident_{link.id}",
                    10.0,
                    link.to_node if link.to_node in self.network.intersections else link.from_node,
                    link.id,
                    AlertSeverity.CRITICAL,
                    AlertCategory.VERIFIED_INCIDENT,
                    "VERIFIED_INCIDENT",
                    None,
                    f"Verified {link.incident_kind.lower()} on {link.id} lane {link.incident_lane}: {link.incident_reason}",
                )
                if a:
                    new_alerts.append(a)

            if not link.is_internal:
                continue
            queued = 0
            total_occ_len = 0.0
            for lane_idx in range(link.lanes):
                for v in vehicles_by_link_lane.get((link.id, lane_idx), []):
                    if v.speed < 2.0:
                        queued += 1
                    total_occ_len += v.spec.length + 2.0
            spill_ratio = total_occ_len / (link.length * link.lanes)
            if spill_ratio >= 0.55 or queued >= 16:
                a = self._emit_alert(
                    sim_time,
                    f"spill_{link.id}",
                    8.0,
                    link.to_node,
                    link.id,
                    AlertSeverity.WARNING if spill_ratio < 0.75 else AlertSeverity.CRITICAL,
                    AlertCategory.QUEUE_SPILLBACK,
                    "SIMULATED_RISK_INDICATOR",
                    None,
                    f"Queue spillback risk on {link.id} ({spill_ratio*100:.0f}% storage occupied, {queued} queued)",
                )
                if a:
                    self.spillback_events_count += 1
                    new_alerts.append(a)

        return new_alerts
