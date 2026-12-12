"""Global Geographical Profiles, Regional Traffic Rules, and GeoJSON Network Importer."""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from enum import Enum
from typing import Any, Dict, List, Optional, Tuple


class TrafficSide(str, Enum):
    RHT = "RHT"  # Right-Hand Traffic (USA, Europe, China, etc.)
    LHT = "LHT"  # Left-Hand Traffic (India, UK, Japan, Australia, etc.)


class RoadClass(str, Enum):
    URBAN_ARTERIAL = "URBAN_ARTERIAL"
    SUBURBAN_COLLECTOR = "SUBURBAN_COLLECTOR"
    RURAL_HIGHWAY = "RURAL_HIGHWAY"
    SCHOOL_ZONE = "SCHOOL_ZONE"


class TopologyType(str, Enum):
    GRID_2X2 = "GRID_2X2"
    CORRIDOR_1X3 = "CORRIDOR_1X3"
    SINGLE_1X1 = "SINGLE_1X1"


class DeploymentContext(str, Enum):
    SIMULATED_ENVIRONMENT = "SIMULATED_ENVIRONMENT"
    MAP_BASED_ENVIRONMENT = "MAP_BASED_ENVIRONMENT"
    REAL_WORLD_CONNECTED_DEPLOYMENT = "REAL_WORLD_CONNECTED_DEPLOYMENT"


@dataclass(frozen=True)
class RegionProfile:
    id: str
    name: str
    country: str
    city: str
    traffic_side: TrafficSide
    road_class: RoadClass
    topology: TopologyType
    lanes_per_direction: int
    speed_limit_kmh: float
    has_cycle_lanes: bool
    pedestrian_rate_per_min: float
    cyclist_rate_per_min: float
    vehicle_mix: Dict[str, float]
    emergency_protocol: str
    deployment_context: DeploymentContext
    calibration_note: str


REGION_PROFILES: Dict[str, RegionProfile] = {
    "GLOBAL_URBAN_2X2": RegionProfile(
        id="GLOBAL_URBAN_2X2",
        name="Standard Urban Grid (2×2)",
        country="International Reference",
        city="Reference District",
        traffic_side=TrafficSide.RHT,
        road_class=RoadClass.URBAN_ARTERIAL,
        topology=TopologyType.GRID_2X2,
        lanes_per_direction=2,
        speed_limit_kmh=50.0,
        has_cycle_lanes=True,
        pedestrian_rate_per_min=8.0,
        cyclist_rate_per_min=2.0,
        vehicle_mix={
            "CAR": 0.44,
            "SUV": 0.14,
            "MOTORCYCLE": 0.12,
            "ELECTRIC_VEHICLE": 0.10,
            "AUTONOMOUS_VEHICLE": 0.04,
            "CITY_BUS": 0.08,
            "SCHOOL_BUS": 0.02,
            "TRUCK": 0.06,
        },
        emergency_protocol="Standard lookahead preemption across 4 nodes",
        deployment_context=DeploymentContext.SIMULATED_ENVIRONMENT,
        calibration_note="Synthetic reference urban grid; calibrate saturation headway and phase splits before field use.",
    ),
    "IN_BLR_CORRIDOR": RegionProfile(
        id="IN_BLR_CORRIDOR",
        name="Bengaluru Arterial Corridor",
        country="India",
        city="Bengaluru",
        traffic_side=TrafficSide.LHT,
        road_class=RoadClass.URBAN_ARTERIAL,
        topology=TopologyType.GRID_2X2,
        lanes_per_direction=2,
        speed_limit_kmh=45.0,
        has_cycle_lanes=True,
        pedestrian_rate_per_min=12.0,
        cyclist_rate_per_min=3.0,
        vehicle_mix={
            "MOTORCYCLE": 0.34,
            "CAR": 0.28,
            "SUV": 0.10,
            "ELECTRIC_VEHICLE": 0.09,
            "CITY_BUS": 0.10,
            "SCHOOL_BUS": 0.03,
            "TRUCK": 0.04,
            "AUTONOMOUS_VEHICLE": 0.02,
        },
        emergency_protocol="LHT green corridor preemption (Ambulance / Fire)",
        deployment_context=DeploymentContext.SIMULATED_ENVIRONMENT,
        calibration_note="Left-Hand Traffic (IRC signal standards); real-world deployment requires local mixed-traffic PCU calibration.",
    ),
    "US_NYC_MIDTOWN": RegionProfile(
        id="US_NYC_MIDTOWN",
        name="Manhattan Midtown Grid",
        country="United States",
        city="New York City",
        traffic_side=TrafficSide.RHT,
        road_class=RoadClass.URBAN_ARTERIAL,
        topology=TopologyType.GRID_2X2,
        lanes_per_direction=2,
        speed_limit_kmh=40.0,
        has_cycle_lanes=True,
        pedestrian_rate_per_min=16.0,
        cyclist_rate_per_min=4.5,
        vehicle_mix={
            "CAR": 0.34,
            "SUV": 0.24,
            "ELECTRIC_VEHICLE": 0.14,
            "AUTONOMOUS_VEHICLE": 0.06,
            "CITY_BUS": 0.10,
            "SCHOOL_BUS": 0.03,
            "TRUCK": 0.06,
            "MOTORCYCLE": 0.03,
        },
        emergency_protocol="MUTCD-aligned multi-block emergency corridor",
        deployment_context=DeploymentContext.SIMULATED_ENVIRONMENT,
        calibration_note="Right-Hand Traffic urban grid; MUTCD yellow/all-red clearance requires field intersection width verification.",
    ),
    "DE_MUNICH_RING": RegionProfile(
        id="DE_MUNICH_RING",
        name="Munich Urban Ring",
        country="Germany",
        city="Munich",
        traffic_side=TrafficSide.RHT,
        road_class=RoadClass.URBAN_ARTERIAL,
        topology=TopologyType.CORRIDOR_1X3,
        lanes_per_direction=2,
        speed_limit_kmh=55.0,
        has_cycle_lanes=True,
        pedestrian_rate_per_min=9.0,
        cyclist_rate_per_min=6.0,
        vehicle_mix={
            "CAR": 0.34,
            "ELECTRIC_VEHICLE": 0.22,
            "AUTONOMOUS_VEHICLE": 0.10,
            "SUV": 0.12,
            "CITY_BUS": 0.10,
            "TRUCK": 0.08,
            "MOTORCYCLE": 0.04,
        },
        emergency_protocol="RiLSA corridor preemption with transit priority",
        deployment_context=DeploymentContext.SIMULATED_ENVIRONMENT,
        calibration_note="Modeled after RiLSA arterial progression; requires local loop-detector validation prior to deployment.",
    ),
    "JP_TOKYO_SHIBUYA": RegionProfile(
        id="JP_TOKYO_SHIBUYA",
        name="Tokyo Scramble Crossing",
        country="Japan",
        city="Tokyo",
        traffic_side=TrafficSide.LHT,
        road_class=RoadClass.URBAN_ARTERIAL,
        topology=TopologyType.SINGLE_1X1,
        lanes_per_direction=2,
        speed_limit_kmh=40.0,
        has_cycle_lanes=True,
        pedestrian_rate_per_min=20.0,
        cyclist_rate_per_min=5.0,
        vehicle_mix={
            "CAR": 0.38,
            "ELECTRIC_VEHICLE": 0.20,
            "AUTONOMOUS_VEHICLE": 0.08,
            "CITY_BUS": 0.12,
            "SUV": 0.08,
            "MOTORCYCLE": 0.08,
            "TRUCK": 0.06,
        },
        emergency_protocol="LHT exclusive pedestrian-clear emergency hold",
        deployment_context=DeploymentContext.SIMULATED_ENVIRONMENT,
        calibration_note="Left-Hand Traffic high-pedestrian scramble junction; pedestrian clearance times must match crossing width.",
    ),
    "HIGHWAY_SUBURBAN": RegionProfile(
        id="HIGHWAY_SUBURBAN",
        name="Suburban Express Highway",
        country="Global Corridor",
        city="Regional Expressway",
        traffic_side=TrafficSide.RHT,
        road_class=RoadClass.RURAL_HIGHWAY,
        topology=TopologyType.CORRIDOR_1X3,
        lanes_per_direction=3,
        speed_limit_kmh=85.0,
        has_cycle_lanes=False,
        pedestrian_rate_per_min=1.5,
        cyclist_rate_per_min=0.0,
        vehicle_mix={
            "CAR": 0.36,
            "SUV": 0.20,
            "TRUCK": 0.18,
            "ELECTRIC_VEHICLE": 0.14,
            "AUTONOMOUS_VEHICLE": 0.08,
            "CITY_BUS": 0.03,
            "MOTORCYCLE": 0.01,
        },
        emergency_protocol="High-speed arterial green-wave preemption",
        deployment_context=DeploymentContext.SIMULATED_ENVIRONMENT,
        calibration_note="High-speed 3-lane suburban arterial; yellow clearance intervals must be extended for >=80 km/h approaches.",
    ),
    "SCHOOL_ZONE_JUNCTION": RegionProfile(
        id="SCHOOL_ZONE_JUNCTION",
        name="School Zone Safety Junction",
        country="Global Safety Module",
        city="Civic School District",
        traffic_side=TrafficSide.RHT,
        road_class=RoadClass.SCHOOL_ZONE,
        topology=TopologyType.SINGLE_1X1,
        lanes_per_direction=2,
        speed_limit_kmh=30.0,
        has_cycle_lanes=True,
        pedestrian_rate_per_min=18.0,
        cyclist_rate_per_min=6.0,
        vehicle_mix={
            "SCHOOL_BUS": 0.18,
            "CAR": 0.36,
            "SUV": 0.22,
            "ELECTRIC_VEHICLE": 0.12,
            "CITY_BUS": 0.06,
            "MOTORCYCLE": 0.04,
            "TRUCK": 0.02,
        },
        emergency_protocol="School-zone speed-capped emergency response",
        deployment_context=DeploymentContext.SIMULATED_ENVIRONMENT,
        calibration_note="Enforces 30 km/h school-zone ceiling and elevated pedestrian scramble frequency.",
    ),
}


def parse_geojson_to_topology(geojson_obj: Dict[str, Any]) -> Dict[str, Any]:
    """Validate and summarize an imported GeoJSON road network into NIRVĀHA map parameters.

    Distinguishes MAP_BASED_ENVIRONMENT from SIMULATED_ENVIRONMENT and rejects invalid schemas.
    """
    if not isinstance(geojson_obj, dict) or geojson_obj.get("type") != "FeatureCollection":
        raise ValueError("GeoJSON import requires a FeatureCollection root object.")
    features = geojson_obj.get("features")
    if not isinstance(features, list) or len(features) == 0:
        raise ValueError("GeoJSON FeatureCollection contains no features.")

    line_coords: List[List[Tuple[float, float]]] = []
    point_names: List[str] = []
    for feat in features:
        if not isinstance(feat, dict):
            continue
        geom = feat.get("geometry") or {}
        props = feat.get("properties") or {}
        gtype = geom.get("type")
        coords = geom.get("coordinates")
        if gtype == "LineString" and isinstance(coords, list) and len(coords) >= 2:
            pts = [(float(c[0]), float(c[1])) for c in coords if isinstance(c, (list, tuple)) and len(c) >= 2]
            if len(pts) >= 2:
                line_coords.append(pts)
        elif gtype == "Point":
            point_names.append(str(props.get("name") or props.get("id") or f"Node {len(point_names)+1}"))

    if not line_coords and not point_names:
        raise ValueError("No valid LineString road segments or Point intersections found in GeoJSON.")

    # Infer topology cleanly from imported feature count
    node_count = max(len(point_names), len(line_coords))
    if node_count <= 1:
        inferred_topo = TopologyType.SINGLE_1X1
    elif node_count <= 3:
        inferred_topo = TopologyType.CORRIDOR_1X3
    else:
        inferred_topo = TopologyType.GRID_2X2

    # Compute approximate geographic span in meters if coordinates look like lon/lat
    all_pts = [p for seg in line_coords for p in seg]
    span_m = 700.0
    if all_pts:
        lons = [p[0] for p in all_pts]
        lats = [p[1] for p in all_pts]
        lat0 = sum(lats) / len(lats)
        dx_m = (max(lons) - min(lons)) * 111320.0 * max(0.2, math.cos(math.radians(lat0)))
        dy_m = (max(lats) - min(lats)) * 110540.0
        span_m = round(max(120.0, min(5000.0, max(dx_m, dy_m))), 1)

    return {
        "inferred_topology": inferred_topo.value,
        "road_segments_count": len(line_coords),
        "intersection_points_count": len(point_names),
        "estimated_span_m": span_m,
        "node_labels": point_names[:4],
        "deployment_context": DeploymentContext.MAP_BASED_ENVIRONMENT.value,
        "calibration_note": "Map-based GeoJSON topology normalized to planar simulation grid; verify local signal timings before field use.",
    }
