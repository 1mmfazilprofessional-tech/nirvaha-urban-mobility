# NIRVĀHA — Global Urban Mobility Orchestration, Traffic Intelligence & Road Safety Platform

NIRVĀHA is a deterministic multi-intersection traffic engineering, global digital-twin simulation, 3D spatial visualization, modular perception, and public road-safety education platform.

> **Engineering & Operational Scope Notice:**
> - **Deterministic Control Core:** Every traffic signal transition, vehicle kinematic update, emergency corridor preemption, safety alert, and classical computer vision measurement uses deterministic equations and explicit safety interlocks—zero LLMs or opaque neural networks control signals.
> - **Environment Classification:** NIRVĀHA explicitly separates **Simulated Environments** (`SIMULATED_ENVIRONMENT`), **Map-Based GeoJSON Topologies** (`MAP_BASED_ENVIRONMENT`), and **Real-World Connected Deployments** (`REAL_WORLD_CONNECTED_DEPLOYMENT`). A simulation is never presented as automatically field-certified for live city deployment without local calibration, hardware-in-the-loop timing checks, and municipal sign-off.

## Key Capabilities

1. **Global Geographical Adaptability (`nirvaha/geo.py`, `TwinConfiguratorPanel.tsx`)**
   - 7 regional presets (`GLOBAL_URBAN_2X2`, `IN_BLR_CORRIDOR`, `US_NYC_MIDTOWN`, `DE_MUNICH_RING`, `JP_TOKYO_SHIBUYA`, `HIGHWAY_SUBURBAN`, `SCHOOL_ZONE_JUNCTION`).
   - Configurable **Left-Hand Traffic (`LHT`)** and **Right-Hand Traffic (`RHT`)** rules, topologies (`GRID_2X2`, `CORRIDOR_1X3`, `SINGLE_1X1`), `1–3` lanes per direction, local speed limits, cycle-lane support, and GeoJSON `FeatureCollection` import.
2. **Real-Time 3D Spatial Twin (`src/components/City3DViewport.tsx`, `src/three/vehicleModels.ts`)**
   - Three.js spatial scene with procedurally articulated multi-part 3D models for **12 vehicle & vulnerable-road-user classes** (`CAR`, `SUV`, `MOTORCYCLE`, `CYCLIST`, `ELECTRIC_VEHICLE`, `AUTONOMOUS_VEHICLE` with LiDAR dome, `CITY_BUS`, `SCHOOL_BUS` with stop-arm, `TRUCK`, `AMBULANCE`, `FIRE_ENGINE`, `POLICE`) plus animated crosswalk pedestrians.
   - Dynamic LHT/RHT cantilevered signal gantries, weather atmosphere (`CLEAR`, `HEAVY_RAIN`, `DENSE_FOG`, `FLOODED_ROAD`), fault caution flashing, 5 damped camera presets, and an instant toggle to the **2D Engineering Plan** (`NetworkCanvas.tsx`).
3. **Deterministic Signal Optimization (`nirvaha/optimizer.py`, `nirvaha/safety.py`)**
   - 3 controller modes under identical safety invariants: **Fixed-Time (A)**, **NIRVĀHA Adaptive (B)** (Max-Pressure + Fair Waiting + Spillback Penalty + Green-Wave Coordination), and **NIRVĀHA V2I Predictive (C)** (connected AV/EV platoon horizon weighting).
   - Mandatory minimum green, 3.0s yellow clearance, 2.0s+ box-empty all-red interlock, conflict-free phase matrix, and multi-node emergency preemption (`AMBULANCE`, `FIRE_ENGINE`, `POLICE`).
4. **Modular Perception & Privacy Governance (`nirvaha/perception.py`, `nirvaha/vision.py`)**
   - Supports `classical_cv` (Running-Average Background Subtraction + Dilation + BFS Contours + Optical Flow), `local_yolo_rest`, and `cloud_vision_rest` REST adapters with automatic deterministic fallback on offline/invalid endpoints.
   - Enforces plate redaction (`plate_redaction_enforced: true`) and SHA-256 track anonymization (`TRK_...`), clearly separating camera ROI measurements from simulated telemetry.
5. **Public Awareness & Road Safety Lab (`src/components/AwarenessLabView.tsx`)**
   - Tailored insights across 5 perspectives (`General Public`, `Students`, `Traffic Researchers`, `Urban Planners`, `Traffic Operators`), an interactive Stopping Distance calculator ($d = v t_r + v^2 / (2\mu g)$), Heavy-Truck Blind-Spot SVG visualizer, and live-twin scenario launchers.
6. **3-Way Scientific Benchmarking & CSV Export (`nirvaha/benchmark.py`, `src/components/BenchmarkView.tsx`)**
   - Identical-seed comparison across `FIXED_TIME`, `NIRVAHA_ADAPTIVE`, and `NIRVAHA_V2I_PREDICTIVE` over 10 metrics with multi-line trajectory charts, CSV export (`/api/compare/csv`), and mathematical documentation.

## Running Locally

### Full-Stack Command Center (Express + Vite + Python IPC on Port 3000)
```bash
npm install
npm run dev
```

### Python Unit & Integration Suite
```bash
python3 -m unittest discover -s tests -v
```
