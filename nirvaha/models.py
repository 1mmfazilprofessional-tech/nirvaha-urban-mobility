"""Domain models, enumerations, vehicle physical specifications, weather & telemetry dataclasses."""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum
from typing import Dict, List, Optional, Tuple


class Direction(str, Enum):
    NORTH = "N"
    EAST = "E"
    SOUTH = "S"
    WEST = "W"

    def opposite(self) -> "Direction":
        return {
            Direction.NORTH: Direction.SOUTH,
            Direction.SOUTH: Direction.NORTH,
            Direction.EAST: Direction.WEST,
            Direction.WEST: Direction.EAST,
        }[self]

    def left_turn_exit(self) -> "Direction":
        return {
            Direction.NORTH: Direction.EAST,
            Direction.EAST: Direction.SOUTH,
            Direction.SOUTH: Direction.WEST,
            Direction.WEST: Direction.NORTH,
        }[self]

    def right_turn_exit(self) -> "Direction":
        return {
            Direction.NORTH: Direction.WEST,
            Direction.WEST: Direction.SOUTH,
            Direction.SOUTH: Direction.EAST,
            Direction.EAST: Direction.NORTH,
        }[self]


class TurnIntent(str, Enum):
    STRAIGHT = "STRAIGHT"
    LEFT = "LEFT"
    RIGHT = "RIGHT"


class VehicleClass(str, Enum):
    CAR = "CAR"
    SUV = "SUV"
    MOTORCYCLE = "MOTORCYCLE"
    ELECTRIC_VEHICLE = "ELECTRIC_VEHICLE"
    AUTONOMOUS_VEHICLE = "AUTONOMOUS_VEHICLE"
    BUS = "BUS"                  # Legacy alias / general city bus
    CITY_BUS = "CITY_BUS"
    SCHOOL_BUS = "SCHOOL_BUS"
    TRUCK = "TRUCK"
    EMERGENCY = "EMERGENCY"      # Legacy alias / ambulance
    AMBULANCE = "AMBULANCE"
    FIRE_ENGINE = "FIRE_ENGINE"
    POLICE = "POLICE"
    CYCLIST = "CYCLIST"


EMERGENCY_CLASSES = frozenset({
    VehicleClass.EMERGENCY,
    VehicleClass.AMBULANCE,
    VehicleClass.FIRE_ENGINE,
    VehicleClass.POLICE,
})

PUBLIC_TRANSIT_CLASSES = frozenset({
    VehicleClass.BUS,
    VehicleClass.CITY_BUS,
    VehicleClass.SCHOOL_BUS,
})

CONNECTED_CLASSES = frozenset({
    VehicleClass.AUTONOMOUS_VEHICLE,
    VehicleClass.ELECTRIC_VEHICLE,
    VehicleClass.AMBULANCE,
    VehicleClass.FIRE_ENGINE,
    VehicleClass.POLICE,
    VehicleClass.EMERGENCY,
})


class SignalColor(str, Enum):
    RED = "RED"
    YELLOW = "YELLOW"
    GREEN = "GREEN"


class PhaseId(str, Enum):
    NS_THROUGH = "NS_THROUGH"
    NS_LEFT = "NS_LEFT"
    EW_THROUGH = "EW_THROUGH"
    EW_LEFT = "EW_LEFT"
    PEDESTRIAN_ALL = "PEDESTRIAN_ALL"
    ALL_RED = "ALL_RED"


class ControllerMode(str, Enum):
    FIXED_TIME = "FIXED_TIME"
    NIRVAHA_ADAPTIVE = "NIRVAHA_ADAPTIVE"
    NIRVAHA_V2I_PREDICTIVE = "NIRVAHA_V2I_PREDICTIVE"


class WeatherCondition(str, Enum):
    CLEAR = "CLEAR"
    HEAVY_RAIN = "HEAVY_RAIN"
    DENSE_FOG = "DENSE_FOG"
    FLOODED_ROAD = "FLOODED_ROAD"


@dataclass(frozen=True)
class WeatherPhysics:
    condition: WeatherCondition
    label: str
    friction_factor: float     # scales braking deceleration
    speed_factor: float        # scales desired cruising speed
    visibility_m: float
    risk_note: str


WEATHER_PROFILES: Dict[WeatherCondition, WeatherPhysics] = {
    WeatherCondition.CLEAR: WeatherPhysics(
        condition=WeatherCondition.CLEAR,
        label="Clear & Dry",
        friction_factor=1.0,
        speed_factor=1.0,
        visibility_m=400.0,
        risk_note="Nominal dry pavement traction and clear sightlines.",
    ),
    WeatherCondition.HEAVY_RAIN: WeatherPhysics(
        condition=WeatherCondition.HEAVY_RAIN,
        label="Heavy Rain (Wet Asphalt)",
        friction_factor=0.68,
        speed_factor=0.82,
        visibility_m=110.0,
        risk_note="Reduced tire-pavement friction (+45% braking distance); increased following headway advised.",
    ),
    WeatherCondition.DENSE_FOG: WeatherPhysics(
        condition=WeatherCondition.DENSE_FOG,
        label="Dense Fog (Low Visibility)",
        friction_factor=0.85,
        speed_factor=0.68,
        visibility_m=45.0,
        risk_note="Sight distance restricted to 45m; optical CV contrast degraded and reaction margin tightened.",
    ),
    WeatherCondition.FLOODED_ROAD: WeatherPhysics(
        condition=WeatherCondition.FLOODED_ROAD,
        label="Localized Road Flooding",
        friction_factor=0.52,
        speed_factor=0.55,
        visibility_m=95.0,
        risk_note="Hydroplaning risk and arterial slowdown; heavy transit and low-clearance vehicles require caution.",
    ),
}


class AlertSeverity(str, Enum):
    INFO = "INFO"
    WARNING = "WARNING"
    CRITICAL = "CRITICAL"


class AlertCategory(str, Enum):
    TTC_PROXIMITY = "TTC_PROXIMITY"
    STOP_LINE_ENCROACHMENT = "STOP_LINE_ENCROACHMENT"
    QUEUE_SPILLBACK = "QUEUE_SPILLBACK"
    PEDESTRIAN_PROTECTION = "PEDESTRIAN_PROTECTION"
    CONGESTION_SHOCKWAVE = "CONGESTION_SHOCKWAVE"
    VERIFIED_INCIDENT = "VERIFIED_INCIDENT"
    EMERGENCY_PREEMPTION = "EMERGENCY_PREEMPTION"
    WEATHER_HAZARD = "WEATHER_HAZARD"
    INTERSECTION_FAULT = "INTERSECTION_FAULT"


@dataclass(frozen=True)
class VehicleSpec:
    v_class: VehicleClass
    length: float       # meters
    width: float        # meters
    max_speed: float    # m/s
    max_accel: float    # m/s^2
    comfort_decel: float  # m/s^2
    pcu: float          # passenger car unit equivalent
    priority_weight: float
    is_zero_emission: bool = False
    v2i_capable: bool = False


VEHICLE_SPECS: Dict[VehicleClass, VehicleSpec] = {
    VehicleClass.MOTORCYCLE: VehicleSpec(
        v_class=VehicleClass.MOTORCYCLE,
        length=2.2,
        width=1.0,
        max_speed=15.5,
        max_accel=3.2,
        comfort_decel=4.5,
        pcu=0.5,
        priority_weight=1.0,
    ),
    VehicleClass.CYCLIST: VehicleSpec(
        v_class=VehicleClass.CYCLIST,
        length=1.9,
        width=0.75,
        max_speed=6.2,
        max_accel=1.8,
        comfort_decel=3.5,
        pcu=0.35,
        priority_weight=1.2,
        is_zero_emission=True,
    ),
    VehicleClass.CAR: VehicleSpec(
        v_class=VehicleClass.CAR,
        length=4.5,
        width=1.9,
        max_speed=13.9,
        max_accel=2.5,
        comfort_decel=4.0,
        pcu=1.0,
        priority_weight=1.0,
    ),
    VehicleClass.SUV: VehicleSpec(
        v_class=VehicleClass.SUV,
        length=4.9,
        width=2.05,
        max_speed=13.5,
        max_accel=2.3,
        comfort_decel=3.8,
        pcu=1.15,
        priority_weight=1.0,
    ),
    VehicleClass.ELECTRIC_VEHICLE: VehicleSpec(
        v_class=VehicleClass.ELECTRIC_VEHICLE,
        length=4.6,
        width=1.92,
        max_speed=14.4,
        max_accel=3.1,
        comfort_decel=4.2,
        pcu=1.0,
        priority_weight=1.1,
        is_zero_emission=True,
        v2i_capable=True,
    ),
    VehicleClass.AUTONOMOUS_VEHICLE: VehicleSpec(
        v_class=VehicleClass.AUTONOMOUS_VEHICLE,
        length=4.65,
        width=1.94,
        max_speed=14.2,
        max_accel=2.7,
        comfort_decel=4.4,
        pcu=0.95,
        priority_weight=1.15,
        is_zero_emission=True,
        v2i_capable=True,
    ),
    VehicleClass.BUS: VehicleSpec(
        v_class=VehicleClass.BUS,
        length=10.5,
        width=2.5,
        max_speed=11.0,
        max_accel=1.4,
        comfort_decel=3.0,
        pcu=2.2,
        priority_weight=2.4,
    ),
    VehicleClass.CITY_BUS: VehicleSpec(
        v_class=VehicleClass.CITY_BUS,
        length=11.2,
        width=2.55,
        max_speed=11.2,
        max_accel=1.5,
        comfort_decel=3.1,
        pcu=2.2,
        priority_weight=2.6,
        is_zero_emission=True,
        v2i_capable=True,
    ),
    VehicleClass.SCHOOL_BUS: VehicleSpec(
        v_class=VehicleClass.SCHOOL_BUS,
        length=10.2,
        width=2.45,
        max_speed=10.0,
        max_accel=1.35,
        comfort_decel=3.2,
        pcu=2.1,
        priority_weight=3.0,
    ),
    VehicleClass.TRUCK: VehicleSpec(
        v_class=VehicleClass.TRUCK,
        length=12.0,
        width=2.55,
        max_speed=10.2,
        max_accel=1.2,
        comfort_decel=2.8,
        pcu=2.5,
        priority_weight=1.4,
    ),
    VehicleClass.EMERGENCY: VehicleSpec(
        v_class=VehicleClass.EMERGENCY,
        length=6.2,
        width=2.3,
        max_speed=18.5,
        max_accel=3.4,
        comfort_decel=4.8,
        pcu=1.5,
        priority_weight=10.0,
        v2i_capable=True,
    ),
    VehicleClass.AMBULANCE: VehicleSpec(
        v_class=VehicleClass.AMBULANCE,
        length=6.2,
        width=2.3,
        max_speed=18.5,
        max_accel=3.4,
        comfort_decel=4.8,
        pcu=1.5,
        priority_weight=10.0,
        v2i_capable=True,
    ),
    VehicleClass.FIRE_ENGINE: VehicleSpec(
        v_class=VehicleClass.FIRE_ENGINE,
        length=9.6,
        width=2.5,
        max_speed=16.8,
        max_accel=2.6,
        comfort_decel=4.0,
        pcu=2.0,
        priority_weight=10.0,
        v2i_capable=True,
    ),
    VehicleClass.POLICE: VehicleSpec(
        v_class=VehicleClass.POLICE,
        length=4.9,
        width=2.0,
        max_speed=20.0,
        max_accel=3.8,
        comfort_decel=5.0,
        pcu=1.2,
        priority_weight=9.5,
        v2i_capable=True,
    ),
}


@dataclass
class Vehicle:
    id: str
    v_class: VehicleClass
    current_link_id: str
    lane_index: int
    distance_on_link: float
    speed: float
    accel: float
    route_links: List[str]
    route_turns: List[TurnIntent]
    spawn_time: float
    waiting_time: float = 0.0
    stopped: bool = False
    in_intersection: Optional[str] = None
    intersection_progress: float = 0.0
    intersection_entry_dir: Optional[Direction] = None
    intersection_turn: Optional[TurnIntent] = None
    intersection_target_link: Optional[str] = None
    intersection_target_lane: int = 0
    world_x: float = 0.0
    world_y: float = 0.0
    heading_rad: float = 0.0
    exited: bool = False
    exit_time: Optional[float] = None
    emergency_target_intersections: List[str] = field(default_factory=list)

    @property
    def spec(self) -> VehicleSpec:
        return VEHICLE_SPECS[self.v_class]


@dataclass
class RoadLink:
    id: str
    from_node: str
    to_node: str
    direction_at_to: Optional[Direction]
    heading_vec: Tuple[float, float]
    start_pos: Tuple[float, float]
    end_pos: Tuple[float, float]
    length: float
    lanes: int = 2
    is_internal: bool = False
    is_entry: bool = False
    is_exit: bool = False
    incident_active: bool = False
    incident_lane: Optional[int] = None
    incident_pos: float = 0.0
    incident_reason: str = ""
    incident_kind: str = "LANE_BLOCKAGE"  # LANE_BLOCKAGE | CONSTRUCTION | FLOOD_POOL | BREAKDOWN

    @property
    def storage_capacity_vehicles(self) -> float:
        return max(4.0, (self.length / 7.0) * self.lanes)


@dataclass
class PedestrianCrosswalk:
    direction: Direction
    waiting_count: int = 0
    max_wait_time: float = 0.0
    total_served: int = 0
    total_wait_accumulated: float = 0.0
    is_walk_active: bool = False


@dataclass
class SignalDecisionRecord:
    id: int
    timestamp: float
    intersection_id: str
    prev_phase: str
    selected_phase: str
    trigger_type: str
    queue_measurements: Dict[str, float]
    waiting_times: Dict[str, float]
    pressure_scores: Dict[str, float]
    safety_constraints: List[str]
    reason: str


@dataclass
class SafetyAlert:
    id: int
    timestamp: float
    intersection_id: str
    link_id: str
    severity: AlertSeverity
    category: AlertCategory
    classification: str
    ttc_seconds: Optional[float]
    message: str


@dataclass
class IntersectionState:
    id: str
    name: str
    x: float
    y: float
    box_half_size: float = 18.0
    active_phase: PhaseId = PhaseId.NS_THROUGH
    pending_phase: Optional[PhaseId] = None
    in_yellow: bool = False
    in_all_red: bool = False
    phase_elapsed: float = 0.0
    phase_target_duration: float = 22.0
    clearance_elapsed: float = 0.0
    emergency_preempt_active: bool = False
    emergency_vehicle_id: Optional[str] = None
    emergency_target_phase: Optional[PhaseId] = None
    signal_fault_flash: bool = False
    crosswalks: Dict[Direction, PedestrianCrosswalk] = field(default_factory=dict)
    last_decision_reason: str = "Initial cycle start"
    phase_pressure_snapshot: Dict[str, float] = field(default_factory=dict)
