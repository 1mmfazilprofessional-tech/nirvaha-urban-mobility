"""Deterministic Mathematical Signal Optimization: Fixed-Time, NIRVĀHA Adaptive, and NIRVĀHA V2I Predictive."""

from __future__ import annotations

from typing import Dict, List, Optional, Tuple

from .geo import TrafficSide
from .models import (
    CONNECTED_CLASSES,
    ControllerMode,
    Direction,
    IntersectionState,
    PUBLIC_TRANSIT_CLASSES,
    PhaseId,
    SignalDecisionRecord,
    TurnIntent,
    Vehicle,
)
from .network import RoadNetwork
from .safety import (
    ALL_RED_CLEARANCE_S,
    EMERGENCY_MIN_GREEN_S,
    MAX_GREEN_S,
    MIN_GREEN_S,
    PEDESTRIAN_WALK_S,
    YELLOW_CLEARANCE_S,
    get_phase_permitted_vehicles,
    verify_phase_conflict_free,
)

FIXED_CYCLE: List[Tuple[PhaseId, float]] = [
    (PhaseId.NS_THROUGH, 22.0),
    (PhaseId.NS_LEFT, 12.0),
    (PhaseId.EW_THROUGH, 22.0),
    (PhaseId.EW_LEFT, 12.0),
]

GAMMA_DOWNSTREAM_SPILLBACK = 0.65
BETA_WAITING_ACCUMULATION = 0.35
KAPPA_COORDINATION_BONUS = 1.8
T_REF_WAIT_S = 25.0
PED_DEMAND_WEIGHT = 0.75


class SignalControllerEngine:
    """Deterministic traffic signal controller supporting FIXED_TIME, NIRVAHA_ADAPTIVE, and NIRVAHA_V2I_PREDICTIVE."""

    def __init__(self, network: RoadNetwork, mode: ControllerMode) -> None:
        self.network = network
        self.mode = mode
        self._decision_seq = 0
        self.decisions: List[SignalDecisionRecord] = []
        self._fixed_idx: Dict[str, int] = {iid: 0 for iid in network.intersections}
        self.platoon_wave_windows: Dict[Tuple[str, Direction], List[Tuple[float, float]]] = {}
        self.phase_switches_count = 0

    def _record_decision(
        self,
        sim_time: float,
        intersection_id: str,
        prev_phase: PhaseId,
        next_phase: PhaseId,
        trigger_type: str,
        queues: Dict[str, float],
        waits: Dict[str, float],
        pressures: Dict[str, float],
        constraints: List[str],
        reason: str,
    ) -> SignalDecisionRecord:
        self._decision_seq += 1
        self.phase_switches_count += 1
        rec = SignalDecisionRecord(
            id=self._decision_seq,
            timestamp=round(sim_time, 2),
            intersection_id=intersection_id,
            prev_phase=prev_phase.value,
            selected_phase=next_phase.value,
            trigger_type=trigger_type,
            queue_measurements={k: round(v, 2) for k, v in queues.items()},
            waiting_times={k: round(v, 2) for k, v in waits.items()},
            pressure_scores={k: round(v, 2) for k, v in pressures.items()},
            safety_constraints=constraints,
            reason=reason,
        )
        self.decisions.append(rec)
        if len(self.decisions) > 250:
            self.decisions = self.decisions[-250:]
        return rec

    def _measure_intersection_state(
        self,
        inst: IntersectionState,
        sim_time: float,
        vehicles_by_link_lane: Dict[Tuple[str, int], List[Vehicle]],
    ) -> Tuple[Dict[str, float], Dict[str, float], Dict[PhaseId, float], Dict[str, float]]:
        side = self.network.traffic_side
        is_v2i = self.mode == ControllerMode.NIRVAHA_V2I_PREDICTIVE
        phase_table = get_phase_permitted_vehicles(side)
        protected_cross_turn = TurnIntent.RIGHT if side == TrafficSide.LHT else TurnIntent.LEFT
        median_lane_idx = self.network.lanes_per_direction - 1

        approach_queues: Dict[str, float] = {}
        approach_waits: Dict[str, float] = {}
        downstream_occ: Dict[Direction, float] = {}

        for d in Direction:
            out_link = self.network.outgoing_by_node_dir.get((inst.id, d))
            if out_link and out_link.is_internal:
                occ = 0.0
                for l_idx in range(out_link.lanes):
                    for v in vehicles_by_link_lane.get((out_link.id, l_idx), []):
                        occ += v.spec.length + 2.2
                downstream_occ[d] = min(1.5, occ / (out_link.length * out_link.lanes))
            else:
                downstream_occ[d] = 0.0

        movement_queue_pcu: Dict[Tuple[Direction, TurnIntent], float] = {}
        movement_wait_score: Dict[Tuple[Direction, TurnIntent], float] = {}
        movement_v2i_bonus: Dict[Tuple[Direction, TurnIntent], float] = {}

        for d in Direction:
            in_link = self.network.incoming_by_node_dir.get((inst.id, d))
            q_total = 0.0
            w_max = 0.0
            for t in TurnIntent:
                movement_queue_pcu[(d, t)] = 0.0
                movement_wait_score[(d, t)] = 0.0
                movement_v2i_bonus[(d, t)] = 0.0

            if in_link:
                for l_idx in range(in_link.lanes):
                    lane_list = sorted(
                        vehicles_by_link_lane.get((in_link.id, l_idx), []),
                        key=lambda veh: veh.distance_on_link,
                        reverse=True,
                    )
                    blocked_by_cross_ahead = False
                    for v in lane_list:
                        turn = v.route_turns[0] if v.route_turns else TurnIntent.STRAIGHT
                        if l_idx == median_lane_idx and turn == protected_cross_turn and in_link.lanes > 1:
                            blocked_by_cross_ahead = True
                        eff_turn = protected_cross_turn if (l_idx == median_lane_idx and blocked_by_cross_ahead) else turn
                        dist_to_stop = max(0.0, in_link.length - v.distance_on_link)

                        if dist_to_stop <= 155.0:
                            proximity_w = 1.0 if v.speed < 3.5 else 0.55
                            pcu_val = v.spec.pcu * proximity_w
                            movement_queue_pcu[(d, eff_turn)] += pcu_val
                            q_total += pcu_val
                            wait_term = v.spec.priority_weight * (
                                1.0 + v.waiting_time / T_REF_WAIT_S
                            ) * (v.waiting_time / 5.0)
                            movement_wait_score[(d, eff_turn)] += wait_term
                            if v.waiting_time > w_max:
                                w_max = v.waiting_time

                            # V2I Predictive: Public Transit Signal Priority + Connected Platoon Anticipation
                            if is_v2i:
                                if v.v_class in PUBLIC_TRANSIT_CLASSES and dist_to_stop <= 125.0:
                                    movement_v2i_bonus[(d, eff_turn)] += 3.2
                                elif v.v_class in CONNECTED_CLASSES and dist_to_stop <= 140.0 and v.speed > 4.0:
                                    movement_v2i_bonus[(d, eff_turn)] += 1.4

            approach_queues[d.value] = q_total
            approach_waits[d.value] = w_max

        coord_by_dir: Dict[Direction, float] = {}
        for d in Direction:
            windows = self.platoon_wave_windows.get((inst.id, d), [])
            active_windows = [
                (t_arr, strength) for (t_arr, strength) in windows if t_arr >= sim_time - 4.0
            ]
            self.platoon_wave_windows[(inst.id, d)] = active_windows
            bonus = 0.0
            for t_arr, strength in active_windows:
                if abs(t_arr - sim_time) <= (7.0 if is_v2i else 5.5):
                    bonus += strength * (1.25 if is_v2i else 1.0)
            coord_by_dir[d] = min(8.0 if is_v2i else 6.0, bonus)

        phase_utilities: Dict[PhaseId, float] = {}
        phase_pressures_str: Dict[str, float] = {}

        for phase in (PhaseId.NS_THROUGH, PhaseId.NS_LEFT, PhaseId.EW_THROUGH, PhaseId.EW_LEFT):
            allowed = phase_table[phase]
            pressure = 0.0
            wait_acc = 0.0
            coord_bonus = 0.0
            v2i_bonus = 0.0
            seen_dirs = set()
            for (d, turn) in allowed:
                if turn == TurnIntent.STRAIGHT:
                    exit_d = d.opposite()
                elif turn == TurnIntent.LEFT:
                    exit_d = d.left_turn_exit()
                else:
                    exit_d = d.right_turn_exit()
                down_pen = GAMMA_DOWNSTREAM_SPILLBACK * downstream_occ.get(exit_d, 0.0) * 10.0
                q_pcu = movement_queue_pcu[(d, turn)]
                if downstream_occ.get(exit_d, 0.0) > 0.85:
                    pressure += max(-8.0, q_pcu * 0.2 - down_pen)
                else:
                    pressure += q_pcu - (0.35 * down_pen if q_pcu > 0 else 0.0)
                wait_acc += movement_wait_score[(d, turn)]
                v2i_bonus += movement_v2i_bonus[(d, turn)]
                if d not in seen_dirs:
                    coord_bonus += KAPPA_COORDINATION_BONUS * coord_by_dir[d]
                    seen_dirs.add(d)

            total_u = pressure + BETA_WAITING_ACCUMULATION * wait_acc + coord_bonus + v2i_bonus
            phase_utilities[phase] = total_u
            phase_pressures_str[phase.value] = round(total_u, 2)

        ped_total = sum(cw.waiting_count for cw in inst.crosswalks.values())
        ped_max_wait = max((cw.max_wait_time for cw in inst.crosswalks.values()), default=0.0)
        ped_u = PED_DEMAND_WEIGHT * ped_total * (1.0 + ped_max_wait / 20.0)
        phase_utilities[PhaseId.PEDESTRIAN_ALL] = ped_u
        phase_pressures_str[PhaseId.PEDESTRIAN_ALL.value] = round(ped_u, 2)

        return approach_queues, approach_waits, phase_utilities, phase_pressures_str

    def _emit_platoon_waves(self, inst: IntersectionState, phase: PhaseId, sim_time: float) -> None:
        if self.mode == ControllerMode.FIXED_TIME:
            return
        table = get_phase_permitted_vehicles(self.network.traffic_side)
        allowed = table.get(phase, frozenset())
        for (d, turn) in allowed:
            if turn != TurnIntent.STRAIGHT:
                continue
            out_link = self.network.outgoing_by_node_dir.get((inst.id, d.opposite()))
            if out_link and out_link.is_internal and out_link.to_node in self.network.intersections:
                transit_time = out_link.length / 13.2
                arr_time = sim_time + transit_time
                key = (out_link.to_node, out_link.direction_at_to)  # type: ignore[arg-type]
                self.platoon_wave_windows.setdefault(key, []).append((arr_time, 1.6))

    def _begin_transition(
        self,
        inst: IntersectionState,
        next_phase: PhaseId,
        sim_time: float,
        trigger_type: str,
        queues: Dict[str, float],
        waits: Dict[str, float],
        pressures: Dict[str, float],
        constraints: List[str],
        reason: str,
        target_green: float,
    ) -> None:
        if not verify_phase_conflict_free(next_phase, self.network.traffic_side):
            raise RuntimeError(f"Blocked unsafe phase transition to {next_phase}")
        prev = inst.active_phase
        inst.pending_phase = next_phase
        inst.phase_target_duration = target_green
        if prev == PhaseId.PEDESTRIAN_ALL:
            inst.in_yellow = False
            inst.in_all_red = True
            inst.clearance_elapsed = 0.0
            for cw in inst.crosswalks.values():
                cw.is_walk_active = False
        else:
            inst.in_yellow = True
            inst.in_all_red = False
            inst.clearance_elapsed = 0.0

        inst.last_decision_reason = reason
        self._record_decision(
            sim_time=sim_time,
            intersection_id=inst.id,
            prev_phase=prev,
            next_phase=next_phase,
            trigger_type=trigger_type,
            queues=queues,
            waits=waits,
            pressures=pressures,
            constraints=constraints,
            reason=reason,
        )

    def step(
        self,
        dt: float,
        sim_time: float,
        vehicles_by_link_lane: Dict[Tuple[str, int], List[Vehicle]],
        vehicles_in_box: Dict[str, int],
        yellow_s: float = YELLOW_CLEARANCE_S,
    ) -> None:
        side = self.network.traffic_side
        for iid, inst in self.network.intersections.items():
            queues, waits, utilities, pressures_str = self._measure_intersection_state(
                inst, sim_time, vehicles_by_link_lane
            )
            inst.phase_pressure_snapshot = pressures_str

            # Degraded Intersection Signal Fault Flash Mode (no green switching until fault cleared)
            if inst.signal_fault_flash:
                inst.last_decision_reason = "Intersection controller in all-way yellow caution flash (fault active)."
                continue

            if inst.in_yellow:
                inst.clearance_elapsed += dt
                if inst.clearance_elapsed >= yellow_s:
                    inst.in_yellow = False
                    inst.in_all_red = True
                    inst.clearance_elapsed = 0.0
                continue

            if inst.in_all_red:
                inst.clearance_elapsed += dt
                box_count = vehicles_in_box.get(iid, 0)
                if inst.clearance_elapsed >= ALL_RED_CLEARANCE_S and box_count == 0:
                    inst.in_all_red = False
                    inst.clearance_elapsed = 0.0
                    next_p = inst.pending_phase or PhaseId.NS_THROUGH
                    inst.active_phase = next_p
                    inst.pending_phase = None
                    inst.phase_elapsed = 0.0
                    if next_p == PhaseId.PEDESTRIAN_ALL:
                        for cw in inst.crosswalks.values():
                            cw.is_walk_active = True
                            cw.total_served += cw.waiting_count
                            cw.waiting_count = 0
                            cw.max_wait_time = 0.0
                    else:
                        self._emit_platoon_waves(inst, next_p, sim_time)
                continue

            inst.phase_elapsed += dt

            # Emergency preemption only on adaptive / V2I controllers (never bypasses safety clearance)
            if (
                self.mode != ControllerMode.FIXED_TIME
                and inst.emergency_preempt_active
                and inst.emergency_target_phase is not None
            ):
                target_p = inst.emergency_target_phase
                if inst.active_phase != target_p:
                    min_g = 5.0 if inst.active_phase == PhaseId.PEDESTRIAN_ALL else EMERGENCY_MIN_GREEN_S
                    if inst.phase_elapsed >= min_g:
                        self._begin_transition(
                            inst,
                            target_p,
                            sim_time,
                            "EMERGENCY_PREEMPTION",
                            queues,
                            waits,
                            pressures_str,
                            [
                                f"MIN_GREEN_MET ({inst.phase_elapsed:.1f}s >= {min_g:.1f}s)",
                                f"YELLOW_CLEARANCE ({yellow_s:.1f}s)",
                                f"ALL_RED_BOX_CLEAR ({ALL_RED_CLEARANCE_S}s)",
                                f"CONFLICT_MATRIX_{side.value}_VERIFIED",
                            ],
                            f"Emergency corridor preemption for {inst.emergency_vehicle_id}: transitioning safely to {target_p.value}.",
                            target_green=24.0,
                        )
                continue

            if inst.active_phase == PhaseId.PEDESTRIAN_ALL:
                if inst.phase_elapsed >= PEDESTRIAN_WALK_S:
                    if self.mode == ControllerMode.FIXED_TIME:
                        next_p, dur = FIXED_CYCLE[self._fixed_idx[iid] % len(FIXED_CYCLE)]
                        trig = "FIXED_CYCLE"
                        reason = f"Pedestrian walk complete ({PEDESTRIAN_WALK_S}s); resuming fixed cycle {next_p.value}."
                    else:
                        veh_phases = [PhaseId.NS_THROUGH, PhaseId.NS_LEFT, PhaseId.EW_THROUGH, PhaseId.EW_LEFT]
                        next_p = max(veh_phases, key=lambda p: utilities[p])
                        dur = max(MIN_GREEN_S, min(MAX_GREEN_S, 12.0 + utilities[next_p] * 1.1))
                        trig = "PEDESTRIAN_CLEARANCE"
                        reason = f"Pedestrian clearance complete; selecting highest-utility phase {next_p.value} (U={utilities[next_p]:.1f})."
                    self._begin_transition(
                        inst,
                        next_p,
                        sim_time,
                        trig,
                        queues,
                        waits,
                        pressures_str,
                        [
                            f"PED_WALK_COMPLETE ({PEDESTRIAN_WALK_S}s)",
                            f"ALL_RED_BOX_CLEAR ({ALL_RED_CLEARANCE_S}s)",
                            f"CONFLICT_MATRIX_{side.value}_VERIFIED",
                        ],
                        reason,
                        target_green=dur,
                    )
                continue

            if self.mode == ControllerMode.FIXED_TIME:
                if inst.phase_elapsed >= inst.phase_target_duration:
                    ped_waiting = sum(cw.waiting_count for cw in inst.crosswalks.values())
                    current_idx = self._fixed_idx[iid]
                    next_idx = (current_idx + 1) % len(FIXED_CYCLE)
                    if next_idx == 0 and ped_waiting > 0:
                        self._fixed_idx[iid] = next_idx
                        self._begin_transition(
                            inst,
                            PhaseId.PEDESTRIAN_ALL,
                            sim_time,
                            "FIXED_CYCLE_PEDESTRIAN",
                            queues,
                            waits,
                            pressures_str,
                            ["FIXED_CYCLE_END", f"YELLOW ({yellow_s:.1f}s)", f"ALL_RED ({ALL_RED_CLEARANCE_S}s)"],
                            f"Fixed cycle end with {ped_waiting} waiting pedestrians; activating exclusive pedestrian phase.",
                            target_green=PEDESTRIAN_WALK_S,
                        )
                    else:
                        self._fixed_idx[iid] = next_idx
                        next_p, dur = FIXED_CYCLE[next_idx]
                        self._begin_transition(
                            inst,
                            next_p,
                            sim_time,
                            "FIXED_CYCLE",
                            queues,
                            waits,
                            pressures_str,
                            ["FIXED_SCHEDULE", f"YELLOW ({yellow_s:.1f}s)", f"ALL_RED ({ALL_RED_CLEARANCE_S}s)"],
                            f"Fixed-time schedule elapsed ({inst.phase_target_duration:.0f}s); rotating to {next_p.value}.",
                            target_green=dur,
                        )
                continue

            # NIRVĀHA Adaptive & NIRVĀHA V2I Predictive Optimization
            if inst.phase_elapsed < MIN_GREEN_S:
                continue

            veh_phases = [PhaseId.NS_THROUGH, PhaseId.NS_LEFT, PhaseId.EW_THROUGH, PhaseId.EW_LEFT]
            current_u = utilities.get(inst.active_phase, 0.0)
            best_veh_p = max(veh_phases, key=lambda p: utilities[p])
            best_veh_u = utilities[best_veh_p]
            ped_u = utilities[PhaseId.PEDESTRIAN_ALL]
            ped_count = sum(cw.waiting_count for cw in inst.crosswalks.values())
            ped_max_wait = max((cw.max_wait_time for cw in inst.crosswalks.values()), default=0.0)

            if ped_count > 0 and ((ped_max_wait >= 50.0 and inst.phase_elapsed >= 12.0) or (ped_count >= 14 and ped_max_wait >= 36.0 and current_u < 3.0)):
                self._begin_transition(
                    inst,
                    PhaseId.PEDESTRIAN_ALL,
                    sim_time,
                    "PEDESTRIAN_DEMAND",
                    queues,
                    waits,
                    pressures_str,
                    [
                        f"MIN_GREEN_MET ({inst.phase_elapsed:.1f}s >= {MIN_GREEN_S}s)",
                        f"PED_WAIT_BOUND ({ped_max_wait:.1f}s)",
                        f"YELLOW ({yellow_s:.1f}s)",
                        f"ALL_RED ({ALL_RED_CLEARANCE_S}s)",
                        f"CONFLICT_MATRIX_{side.value}_VERIFIED",
                    ],
                    f"Pedestrian scramble triggered: {ped_count} pedestrians waiting (max wait {ped_max_wait:.1f}s, U_ped={ped_u:.1f}).",
                    target_green=PEDESTRIAN_WALK_S,
                )
                continue

            if inst.phase_elapsed >= MAX_GREEN_S:
                others = [p for p in veh_phases if p != inst.active_phase]
                alt_p = max(others, key=lambda p: utilities[p])
                if utilities[alt_p] > 0.2 or ped_count > 0:
                    if ped_count > 0 and ped_max_wait >= 25.0:
                        next_p = PhaseId.PEDESTRIAN_ALL
                        dur = PEDESTRIAN_WALK_S
                        reason = f"Max green ({MAX_GREEN_S}s) reached; serving {ped_count} waiting pedestrians."
                    else:
                        next_p = alt_p
                        dur = max(MIN_GREEN_S, min(MAX_GREEN_S, 12.0 + utilities[alt_p] * 1.1))
                        reason = f"Max green cap ({MAX_GREEN_S}s) enforced; rotating to {alt_p.value} (U={utilities[alt_p]:.1f})."
                    self._begin_transition(
                        inst,
                        next_p,
                        sim_time,
                        "MAX_GREEN_CAP",
                        queues,
                        waits,
                        pressures_str,
                        [
                            f"MAX_GREEN_REACHED ({MAX_GREEN_S}s)",
                            f"YELLOW ({yellow_s:.1f}s)",
                            f"ALL_RED ({ALL_RED_CLEARANCE_S}s)",
                            f"CONFLICT_MATRIX_{side.value}_VERIFIED",
                        ],
                        reason,
                        target_green=dur,
                    )
                continue

            should_switch = False
            trigger = "V2I_PREDICTIVE_TSP" if self.mode == ControllerMode.NIRVAHA_V2I_PREDICTIVE else "ADAPTIVE_OPTIMIZATION"
            if best_veh_p != inst.active_phase:
                if current_u <= 0.6 and best_veh_u >= 1.2:
                    should_switch = True
                    reason = (
                        f"Active phase {inst.active_phase.value} cleared (U={current_u:.1f}); "
                        f"switching to {best_veh_p.value} (U={best_veh_u:.1f})."
                    )
                elif current_u < 0.0 and best_veh_u >= 1.0 and inst.phase_elapsed >= 10.0:
                    should_switch = True
                    trigger = "SPILLBACK_PROTECTION"
                    reason = (
                        f"Downstream spillback penalty reduced {inst.active_phase.value} (U={current_u:.1f}); "
                        f"rerouting green to {best_veh_p.value} (U={best_veh_u:.1f})."
                    )
                elif (
                    inst.phase_elapsed >= 16.0
                    and best_veh_u >= max(current_u * 1.55 + 5.0, current_u + 8.5)
                ):
                    should_switch = True
                    reason = (
                        f"Utility ({best_veh_u:.1f} vs {current_u:.1f}) exceeded "
                        f"discharge-preserving threshold; switching to {best_veh_p.value}."
                    )

            if should_switch:
                dur = max(MIN_GREEN_S, min(MAX_GREEN_S, 12.0 + best_veh_u * 1.15))
                self._begin_transition(
                    inst,
                    best_veh_p,
                    sim_time,
                    trigger,
                    queues,
                    waits,
                    pressures_str,
                    [
                        f"MIN_GREEN_MET ({inst.phase_elapsed:.1f}s >= {MIN_GREEN_S}s)",
                        f"UTILITY_GAIN ({best_veh_u:.1f} > {current_u:.1f})",
                        f"YELLOW ({yellow_s:.1f}s)",
                        f"ALL_RED ({ALL_RED_CLEARANCE_S}s)",
                        f"CONFLICT_MATRIX_{side.value}_VERIFIED",
                    ],
                    reason,
                    target_green=dur,
                )
