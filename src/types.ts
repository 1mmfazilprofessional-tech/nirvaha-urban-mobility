export type ControllerMode = 'FIXED_TIME' | 'NIRVAHA_ADAPTIVE' | 'NIRVAHA_V2I_PREDICTIVE';

export type ViewTab = 'twin' | 'awareness' | 'decisions' | 'safety' | 'benchmarks';

export type TrafficSide = 'RHT' | 'LHT';
export type TopologyType = 'GRID_2X2' | 'CORRIDOR_1X3' | 'SINGLE_1X1';
export type WeatherCondition = 'CLEAR' | 'HEAVY_RAIN' | 'DENSE_FOG' | 'FLOODED_ROAD';
export type DeploymentContext =
  | 'SIMULATED_ENVIRONMENT'
  | 'MAP_BASED_ENVIRONMENT'
  | 'REAL_WORLD_CONNECTED_DEPLOYMENT';

export type VehicleClass =
  | 'CAR'
  | 'SUV'
  | 'MOTORCYCLE'
  | 'ELECTRIC_VEHICLE'
  | 'AUTONOMOUS_VEHICLE'
  | 'BUS'
  | 'CITY_BUS'
  | 'SCHOOL_BUS'
  | 'TRUCK'
  | 'EMERGENCY'
  | 'AMBULANCE'
  | 'FIRE_ENGINE'
  | 'POLICE'
  | 'CYCLIST';

export interface ApproachSignal {
  through: 'RED' | 'YELLOW' | 'GREEN';
  left: 'RED' | 'YELLOW' | 'GREEN';
  ped_walk: boolean;
  ped_waiting: number;
}

export interface IntersectionSnapshot {
  id: string;
  name: string;
  x: number;
  y: number;
  box_half_size: number;
  active_phase: string;
  in_yellow: boolean;
  in_all_red: boolean;
  signal_fault_flash: boolean;
  phase_elapsed: number;
  phase_target: number;
  emergency_preempt: boolean;
  emergency_vehicle_id: string | null;
  signals: Record<'N' | 'E' | 'S' | 'W', ApproachSignal>;
  queues: Record<'N' | 'E' | 'S' | 'W', number>;
  pressures: Record<string, number>;
  last_reason: string;
}

export interface LinkSnapshot {
  id: string;
  from_node: string;
  to_node: string;
  start_pos: [number, number];
  end_pos: [number, number];
  length: number;
  lanes: number;
  is_internal: boolean;
  is_entry: boolean;
  is_exit: boolean;
  vehicle_count: number;
  density: number;
  avg_speed: number;
  incident_active: boolean;
  incident_lane: number | null;
  incident_pos: number;
  incident_reason: string;
  incident_kind: string;
}

export interface VehicleSnapshot {
  id: string;
  v_class: VehicleClass;
  x: number;
  y: number;
  heading: number;
  length: number;
  width: number;
  speed: number;
  waiting_time: number;
  stopped: boolean;
  link_id: string;
  in_intersection: string | null;
}

export interface DecisionRecord {
  id: number;
  timestamp: number;
  intersection_id: string;
  prev_phase: string;
  selected_phase: string;
  trigger_type: string;
  queue_measurements: Record<string, number>;
  waiting_times: Record<string, number>;
  pressure_scores: Record<string, number>;
  safety_constraints: string[];
  reason: string;
}

export interface SafetyAlertRecord {
  id: number;
  timestamp: number;
  intersection_id: string;
  link_id: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  category: string;
  classification: 'SIMULATED_RISK_INDICATOR' | 'VERIFIED_INCIDENT' | 'SAFETY_INTERLOCK';
  ttc_seconds: number | null;
  message: string;
}

export interface HistoryPoint {
  t: number;
  avg_wait: number;
  queued: number;
  throughput: number;
  ped_avg_wait: number;
}

export interface SimMetrics {
  sim_time_s: number;
  active_vehicles: number;
  total_queued_vehicles: number;
  max_queue_observed: number;
  total_exited: number;
  throughput_veh_per_hr: number;
  avg_wait_time_s: number;
  avg_travel_time_s: number;
  ped_avg_wait_s: number;
  emergency_delay_s: number;
  spillback_events: number;
  ttc_warnings: number;
  intersection_utilization_pct: number;
  signal_switches_per_min: number;
  zero_emission_share_pct: number;
  v2i_connected_share_pct: number;
}

export interface GeographySnapshot {
  region_id: string;
  region_name: string;
  country: string;
  city: string;
  traffic_side: TrafficSide;
  topology: TopologyType;
  lanes_per_direction: number;
  speed_limit_kmh: number;
  has_cycle_lanes: boolean;
  deployment_context: DeploymentContext;
  calibration_note: string;
}

export interface WeatherSnapshot {
  condition: WeatherCondition;
  label: string;
  friction_factor: number;
  speed_factor: number;
  visibility_m: number;
  risk_note: string;
}

export interface SimulationSnapshot {
  mode: ControllerMode;
  scenario_id: string;
  scenario_name: string;
  scenario_category: string;
  density_scale: number;
  geography: GeographySnapshot;
  weather: WeatherSnapshot;
  metrics: SimMetrics;
  intersections: IntersectionSnapshot[];
  links: LinkSnapshot[];
  vehicles: VehicleSnapshot[];
  emergency_corridor: {
    active: boolean;
    vehicle_id: string | null;
    nodes: string[];
    links: string[];
  };
  decisions: DecisionRecord[];
  alerts: SafetyAlertRecord[];
  history: HistoryPoint[];
  db_summary?: {
    decisions_logged: number;
    alerts_logged: number;
    benchmarks_logged: number;
  };
}

export interface RegionProfile {
  id: string;
  name: string;
  country: string;
  city: string;
  traffic_side: TrafficSide;
  road_class: string;
  topology: TopologyType;
  lanes_per_direction: number;
  speed_limit_kmh: number;
  has_cycle_lanes: boolean;
  pedestrian_rate_per_min: number;
  cyclist_rate_per_min: number;
  vehicle_mix: Record<string, number>;
  emergency_protocol: string;
  deployment_context: DeploymentContext;
  calibration_note: string;
}

export interface VisionAnalysis {
  intersection_id: string;
  backend: string;
  algorithm: string;
  provider_id: string;
  source_classification: string;
  fallback_used: boolean;
  fallback_reason?: string;
  frame_width: number;
  frame_height: number;
  frame_data_url: string;
  cv_detected_total: number;
  ground_truth_total: number;
  cv_roi_counts: Record<'N' | 'E' | 'S' | 'W', number>;
  ground_truth_roi_counts: Record<'N' | 'E' | 'S' | 'W', number>;
  roi_pixel_occupancy: Record<'N' | 'E' | 'S' | 'W', number>;
  active_motion_vectors: number;
  simulated_class_breakdown?: Record<string, number>;
  anonymized_tracks_sample?: Array<{
    track_id: string;
    class: string;
    lane: number;
    speed_kmh: number;
    link_id: string;
  }>;
  privacy_policy?: {
    plate_redaction_enforced: boolean;
    anonymize_track_ids: boolean;
    retention_hours: number;
    access_scope: string;
  };
  available_providers?: string[];
}

export interface BenchmarkResult {
  scenario_id: string;
  scenario_name: string;
  region_id: string;
  duration_s: number;
  seed: number;
  density_scale: number;
  fixed_time: SimMetrics;
  nirvaha_adaptive: SimMetrics;
  nirvaha_v2i_predictive: SimMetrics;
  deltas: {
    avg_wait_reduction_pct: number;
    max_queue_reduction_pct: number;
    throughput_gain_pct: number;
    travel_time_reduction_pct: number;
    emergency_delay_reduction_pct: number;
    ped_wait_reduction_pct: number;
    v2i_avg_wait_reduction_pct: number;
    v2i_throughput_gain_pct: number;
    v2i_emergency_delay_reduction_pct: number;
  };
  series: {
    fixed_time: HistoryPoint[];
    nirvaha_adaptive: HistoryPoint[];
    nirvaha_v2i_predictive: HistoryPoint[];
  };
  decision_counts: {
    fixed_time: number;
    nirvaha_adaptive: number;
    nirvaha_v2i_predictive: number;
  };
}

export interface ScenarioItem {
  id: string;
  name: string;
  description: string;
  category?: string;
  demand_multiplier: number;
  default_weather?: WeatherCondition;
}
