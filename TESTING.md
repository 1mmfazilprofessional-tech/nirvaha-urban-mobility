# Testing & Validation — NIRVĀHA

## 1. Python Unit & Integration Suite

```bash
python3 -m unittest discover -s tests -v
```

### Verified Test Cases (`tests/test_nirvaha.py` — 13 Passing Tests)

1. `test_conflict_matrix_safety_invariants` — Verifies every active phase is mutually conflict-free (`RHT` and `LHT`) and pedestrian scrambles never mix with vehicular green signals.
2. `test_network_topology_and_dijkstra_routing` — Validates `GRID_2X2` node/link structure and shortest-path routing.
3. `test_no_vehicle_overlap_and_safe_clearance` — Steps peak tidal rush and asserts positive rear-bumper separation (`>= 0.4m`) and box safety invariants.
4. `test_deterministic_reproducibility` — Confirms identical seeds yield bit-identical metrics and decision traces.
5. `test_emergency_corridor_preemption_and_clearance` — Dispatches a `FIRE_ENGINE`, verifies `EMERGENCY_PREEMPTION` recording, and confirms full corridor exit.
6. `test_emergency_all_classes_and_i3_to_i4_corridor` — Verifies `AMBULANCE`, `FIRE_ENGINE`, and `POLICE` complete multi-intersection corridors via both `I1 -> I2 -> I4` and `I1 -> I3 -> I4` (`I3_to_I4`) under strict conflict-matrix and separation invariants.
7. `test_emergency_clearance_under_congestion_and_blocking_leader` — Verifies previously deadlocking seeds (`5`, `10`, `30`) under `TIDAL_MORNING_RUSH` congestion safely clear incompatible blocking leaders and complete corridor traversal without breaking yellow/all-red/pedestrian/separation invariants.
8. `test_classical_vision_pipeline` — Validates PNG synthesis, contour detection, and N/E/S/W ROI counting.
9. `test_sqlite_persistence_and_3way_benchmark_csv` — Validates SQLite telemetry logging, 3-way benchmark execution (`FIXED_TIME`, `NIRVAHA_ADAPTIVE`, `NIRVAHA_V2I_PREDICTIVE`), and CSV export structure.
10. `test_lht_topologies_and_multi_lane_separation` — Validates `IN_BLR_CORRIDOR` (`LHT`, `CORRIDOR_1X3`, `3` lanes) and `SINGLE_1X1` topologies with zero overlap.
11. `test_geojson_import_and_map_context` — Validates GeoJSON `FeatureCollection` parsing and `MAP_BASED_ENVIRONMENT` labeling.
12. `test_weather_hazard_and_signal_fault_interlock` — Validates `FLOODED_ROAD` speed/friction physics and `signal_fault_flash` safety behavior.
13. `test_perception_adapter_fallback_and_privacy_policy` — Confirms offline REST perception adapters deterministically fall back to `classical_cv` while enforcing `plate_redaction_enforced: true` and `TRK_` pseudonymization.

## 2. Frontend Compilation & Type Checking

- `npm run lint` (`tsc --noEmit`) — Verified passing (`0` errors).
- `npm run build` (`vite build`) — Verified passing (`0` bundle errors).

## 3. Headless Chromium + WebGL Visual Verification

- Launched `chrome-headless-shell` with SwiftShader WebGL against live Express server (`http://127.0.0.1:3000`).
- Verified `919x558` active Three.js WebGL canvas, `0` console errors, `0` page errors, live `Download ZIP` trigger (`nirvaha_platform.zip`), and captured 6 screenshots in `screenshots/`.
